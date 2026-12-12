import base64
import hashlib
import json
import unittest
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from urllib.parse import urlsplit

from renderer import InvalidDocument, run_tool
from signed_storage import JobStorage, NoRedirect, Transfers
from test_worker import JOB, JOB_ID, ORIGINAL, RECORD, ROUTES, convert
from worker import Callback, direct_handler, process, services


CALLBACK = 'https://api.example.test/internal/v1/pdf-extractions/previews'
CALLBACK_TOKEN = 'callback-test-value-' * 2
TRANSFER_TOKEN = 'transfer-test-value-' * 2
SOURCE = b'original bytes'
ETAG = 'b' * 32
REGION = 'ap-northeast-2'
TARGET = f'https://{ROUTES.bucket}.s3.{REGION}.amazonaws.com/'
SIGNATURE = '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=300&X-Amz-Signature=' + 'a' * 64
EVENT = {**RECORD, 's3': {**RECORD['s3'], 'object': {'key': ORIGINAL, 'size': len(SOURCE), 'eTag': ETAG}}}
COMMAND = {'eventSource': 'aws:sqs', 'messageId': 'm1',
           'body': json.dumps({'operation': 'CONVERT', 'jobId': JOB_ID})}
ENV = {'AWS_REGION': REGION, 'PDF_BUCKET': ROUTES.bucket, 'DOCUMENT_ORIGINAL_PREFIX': ROUTES.original,
       'DOCUMENT_PREVIEW_PREFIX': ROUTES.preview, 'PDF_INPUT_PREFIX': ROUTES.extraction,
       'DOCUMENT_PREVIEW_CALLBACK_URL': CALLBACK, 'DOCUMENT_PREVIEW_CALLBACK_TOKEN': CALLBACK_TOKEN}


class Response(BytesIO):
    def __init__(self, data, status=200):
        super().__init__(data)
        self.status, self.headers = status, {'Content-Length': str(len(data))}


class Exchange:
    def __init__(self):
        self.objects = {ORIGINAL: SOURCE}
        self.history = []
        self.ready = False
        self.failed = False
        self.race = False
        self.drop_callback = None
        self.callback_failure = None
        self.metadata = {'originalFileKey': ORIGINAL, 'size': len(SOURCE), 'trackingVersion': 1, 'sourceETag': '"' + ETAG + '"'}
        self.grant_failure = None
        self.find_failure = None
        self.modify_grant = lambda grant: grant

    def open(self, req, timeout):
        if req.full_url == CALLBACK:
            assert req.get_header('Authorization') == 'Bearer ' + CALLBACK_TOKEN
            payload = json.loads(req.data)
            self.history.append(payload['status'])
            self.callback_generation = payload.get('generation', 0)
            if self.callback_failure:
                status, data = self.callback_failure
                raise HTTPError(req.full_url, status, 'test', {}, BytesIO(data))
            if self.drop_callback == 'before_commit':
                raise ConnectionResetError()
            self.ready = payload['status'] == 'READY'
            self.failed = payload['status'] == 'FAILED'
            if self.drop_callback == 'after_commit':
                raise ConnectionResetError()
            return Response(b'', 204)
        if req.full_url == CALLBACK.replace('/previews', '/preview-transfers/jobs'):
            assert req.get_header('Authorization') == 'Bearer ' + TRANSFER_TOKEN
            payload = json.loads(req.data)
            assert payload['jobId'] == JOB_ID
            if payload.get('generation', 0) != getattr(self, 'generation', 0):
                return Response(b'', 204)
            if payload.get('signal'):
                self.history.append(payload['signal'])
                return Response(b'', 204)
            self.history.append('LOOKUP')
            if self.grant_failure:
                status, data = self.grant_failure
                raise HTTPError(req.full_url, status, 'test', {}, BytesIO(data))
            if self.failed:
                return Response(b'', 204)
            return Response(json.dumps(self.metadata).encode())
        if req.full_url == CALLBACK.replace('/previews', '/preview-transfers'):
            assert req.get_header('Authorization') == 'Bearer ' + TRANSFER_TOKEN
            return self.issue(req)
        assert req.get_header('Authorization') is None
        key = urlsplit(req.full_url).path[1:]
        self.history.append((req.get_method(), key))
        if req.get_method() == 'GET':
            assert req.get_header('If-match') == '"' + ETAG + '"'
            return Response(self.objects[key])
        body = req.data.read()
        assert req.get_header('Content-length') == str(len(body))
        assert req.get_header('If-none-match') == '*'
        assert req.get_header('X-amz-checksum-sha256') == base64.b64encode(hashlib.sha256(body).digest()).decode()
        if self.race and key == JOB.preview:
            self.objects[key] = b'%PDF concurrent winner'
        if key in self.objects:
            raise HTTPError(req.full_url, 412, 'exists', {}, BytesIO())
        self.objects[key] = body
        return Response(b'')

    def issue(self, req):
        claim = json.loads(req.data)
        assert (claim['jobId'], claim['originalFileKey'], claim['sourceETag']) == (JOB_ID, ORIGINAL, ETAG)
        operation = claim['operation']
        self.history.append(operation)
        if self.grant_failure:
            status, data = self.grant_failure
            raise HTTPError(req.full_url, status, 'test', {}, BytesIO(data))
        key = {'SOURCE': ORIGINAL, 'PREVIEW_FIND': JOB.preview, 'PREVIEW_RECOVER': JOB.preview, 'PREVIEW_WRITE': JOB.preview,
               'INPUT_WRITE': JOB.extraction, 'INPUT_VERIFY': JOB.extraction}[operation]
        if operation == 'SOURCE':
            assert claim['size'] == len(SOURCE)
        if operation.startswith('INPUT_'):
            assert self.ready
        if operation == 'PREVIEW_FIND':
            if self.find_failure:
                raise HTTPError(req.full_url, self.find_failure, 'test', {}, BytesIO())
            if key not in self.objects:
                return Response(b'', 204)
        if operation == 'INPUT_VERIFY':
            assert hashlib.sha256(self.objects[key]).hexdigest() == claim['sha256']
            assert len(self.objects[key]) == claim['size']
            return Response(b'', 204)
        if operation.endswith('_WRITE'):
            checksum = base64.b64encode(bytes.fromhex(claim['sha256'])).decode()
            grant = {'method': 'PUT', 'size': claim['size'], 'sha256': claim['sha256'], 'headers': {
                'Content-Type': 'application/pdf', 'If-None-Match': '*', 'x-amz-checksum-sha256': checksum,
                'Content-Length': str(claim['size'])}}
            return self.grant_response(grant, key)
        data = self.objects[key]
        grant = {'method': 'GET', 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest(),
                 'headers': {'If-Match': '"' + ETAG + '"'}}
        return self.grant_response(grant, key)

    def grant_response(self, grant, key):
        grant['url'] = TARGET + key + SIGNATURE
        return Response(json.dumps(self.modify_grant(grant)).encode())


class TransferChecks(unittest.TestCase):
    def setUp(self):
        self.callback = Callback(CALLBACK, CALLBACK_TOKEN)
        self.storage = Transfers(self.callback, TRANSFER_TOKEN, ROUTES.bucket, REGION)
        self.exchange = Exchange()
        self.callback.opener = self.storage.opener = self.exchange
        self.convert = Mock(side_effect=convert)

    def invoke(self, event=EVENT, remaining_ms=120000):
        def run(job, storage, callback, remaining):
            return process(job, storage, callback, remaining, self.convert)
        context = Mock()
        context.get_remaining_time_in_millis.return_value = remaining_ms
        with patch('worker.services', return_value=(ROUTES, self.storage, self.callback)), patch('worker.process', run):
            return direct_handler({'Records': [event]}, context)

    def test_command_replay_completes_input_after_ready_callback_disconnect(self):
        for mode in ('before_commit', 'after_commit'):
            with self.subTest(mode=mode):
                exchange = Exchange()
                self.callback.opener = self.storage.opener = exchange
                exchange.drop_callback = mode
                self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
                self.assertNotIn(JOB.extraction, exchange.objects)
                self.assertEqual(mode == 'after_commit', exchange.ready)
                preview = exchange.objects[JOB.preview]
                exchange.drop_callback = None
                self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
                self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
                self.assertEqual(['INPUT_VERIFY', 'INPUT_PUBLISHED'], exchange.history[-2:])
                self.assertEqual(SOURCE, exchange.objects[ORIGINAL])
                self.assertEqual(preview, exchange.objects[JOB.preview])
                self.assertEqual(preview, exchange.objects[JOB.extraction])

    def test_retry_generation_reaches_callback_and_stale_commands_do_not_render(self):
        self.exchange.generation = 1
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.convert.assert_not_called()
        command = {**COMMAND, 'body': json.dumps({'jobId': JOB_ID, 'operation': 'CONVERT', 'generation': 1})}
        self.assertEqual({'batchItemFailures': []}, self.invoke(command))
        self.assertEqual(1, self.exchange.callback_generation)
        self.assertEqual('INPUT_PUBLISHED', self.exchange.history[-1])
        self.convert.assert_called_once()

    def test_stale_completion_acknowledges_message_without_publishing_or_signalling(self):
        for status, render_effect in [('READY', convert), ('FAILED', InvalidDocument())]:
            with self.subTest(status=status):
                exchange = Exchange()
                exchange.callback_failure = (409, b'{"code":"PDF_PREVIEW_STALE_ATTEMPT"}')
                self.callback.opener = self.storage.opener = exchange
                self.convert.side_effect = render_effect
                self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
                self.assertEqual(status, exchange.history[-1])
                self.assertNotIn(JOB.extraction, exchange.objects)

    def test_other_callback_errors_still_fail_the_message(self):
        for fault in [(409, b'{"code":"PDF_EXTRACTION_RESULT_CONFLICT"}'), (409, b'not json'),
                      (503, b'{"code":"PDF_PREVIEW_STALE_ATTEMPT"}')]:
            with self.subTest(fault=fault):
                self.exchange.callback_failure = fault
                self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
                self.assertEqual(['READY', 'INTERRUPTED'], self.exchange.history[-2:])
                self.assertNotIn(JOB.extraction, self.exchange.objects)

    def test_lookup_retries_unknown_or_unavailable_and_acknowledges_deleted(self):
        for fault in [(404, b'{}'), (401, b'{}'), (503, b'{}')]:
            self.exchange.grant_failure = fault
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.exchange.grant_failure = (404, b'{"code":"PDF_EXTRACTION_NOT_FOUND"}')
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.convert.assert_not_called()

    def test_terminal_invalid_document_replay_acknowledges_without_reconversion(self):
        self.convert.side_effect = InvalidDocument()
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.assertEqual('FAILED', self.exchange.history[-1])
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.assertEqual('LOOKUP', self.exchange.history[-1])
        self.convert.assert_called_once()

    def test_interrupted_renderer_stays_in_queue_and_does_not_mark_document_failed(self):
        with TemporaryDirectory() as temp, patch('renderer.ZIP_TOOLS', Path(temp)):
            launcher = Path(temp) / 'prlimit'
            launcher.write_text('#!/bin/sh\nkill -TERM $$\n')
            launcher.chmod(0o755)
            self.convert.side_effect = lambda source, timeout: run_tool(['soffice'], source.parent, timeout)
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.assertIn('INTERRUPTED', self.exchange.history)
        self.assertNotIn('FAILED', self.exchange.history)
        self.assertEqual({ORIGINAL: SOURCE}, self.exchange.objects)
        self.convert.side_effect = convert
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.assertEqual(self.exchange.objects[JOB.preview], self.exchange.objects[JOB.extraction])

    def test_full_document_timeout_or_unclassified_engine_exit_retries_then_succeeds(self):
        with TemporaryDirectory() as temp, patch('renderer.ZIP_TOOLS', Path(temp)):
            launcher = Path(temp) / 'prlimit'
            launcher.write_text('#!/bin/sh\nsleep 5\n')
            launcher.chmod(0o755)
            def shortened_test_deadline(source, timeout):
                self.assertEqual(70, timeout)
                return run_tool(['ahwp'], source.parent, 0.05)
            self.convert.side_effect = shortened_test_deadline
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
            launcher.write_text('#!/bin/sh\nexit 1\n')
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.assertFalse(self.exchange.failed)
        self.convert.side_effect = convert
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.assertTrue(self.exchange.ready)

    def test_invalid_command_and_cross_job_metadata_never_request_source_grant(self):
        for cmd in [{'Records': [EVENT]}, {'Event': 's3:TestEvent'},
                    {'jobId': JOB_ID, 'operation': 'READ'}, {'jobId': JOB_ID, 'operation': 'CONVERT', 'key': ORIGINAL},
                    {'jobId': 'not-a-uuid', 'operation': 'CONVERT'}]:
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]},
                             self.invoke({**COMMAND, 'body': json.dumps(cmd)}))
        self.assertEqual([], self.exchange.history)
        for key in [ORIGINAL + '.pdf', ORIGINAL.replace(JOB_ID, '1' + JOB_ID[1:]),
                    ORIGINAL.replace(ROUTES.original, 'other/originals/')]:
            self.exchange.metadata['originalFileKey'] = key
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.assertEqual(['LOOKUP'] * 3, self.exchange.history)

    def test_real_entry_point_replay_confirms_identical_input_without_rendering_again(self):
        self.invoke()
        self.assertEqual(['SOURCE', ('GET', ORIGINAL), 'PREVIEW_FIND', 'PREVIEW_WRITE', ('PUT', JOB.preview),
                          'READY', 'INPUT_WRITE', ('PUT', JOB.extraction)], self.exchange.history)
        self.assertEqual(SOURCE, self.exchange.objects[ORIGINAL])
        self.invoke()
        self.convert.assert_called_once()
        self.assertEqual('INPUT_VERIFY', self.exchange.history[-1])
        self.assertEqual(self.exchange.objects[JOB.preview], self.exchange.objects[JOB.extraction])

    def test_stage_loser_reads_and_publishes_winner(self):
        self.exchange.race = True
        self.invoke()
        self.assertEqual(b'%PDF concurrent winner', self.exchange.objects[JOB.extraction])
        self.assertEqual(1, self.exchange.history.count('PREVIEW_FIND'))
        self.assertEqual(1, self.exchange.history.count('PREVIEW_RECOVER'))

    def test_only_deleted_job_is_a_success(self):
        settings = [(404, b'{"code":"PDF_EXTRACTION_NOT_FOUND"}'), (404, b'{}'), (404, b'not json'),
                    (401, b'{}'), (503, b'{}')]
        for pair in settings:
            with self.subTest(status=pair):
                self.exchange.grant_failure = pair
                if pair == settings[0]:
                    self.invoke()
                    continue
                with self.assertRaisesRegex(RuntimeError, 'PREVIEW_TRANSFER_HTTP_'):
                    self.invoke()
        self.convert.assert_not_called()

    def test_failed_conversion_preserves_original_and_reports_failed(self):
        self.convert.side_effect = InvalidDocument()
        self.invoke()
        self.assertEqual('FAILED', self.exchange.history[-1])
        self.assertEqual({ORIGINAL: SOURCE}, self.exchange.objects)

    def test_wrong_digest_size_etag_and_untrusted_headers_do_not_report_a_document_failure(self):
        changes = [{'sha256': 'a' * 64}, {'size': len(SOURCE) + 1}, {'headers': {'If-Match': '"' + 'c' * 32 + '"'}},
                   {'headers': {'Authorization': 'unexpected'}}, {'headers': {'If-Match': 'bad'}}, {'method': 'POST'}]
        for change in changes:
            with self.subTest(change=change), self.assertRaises(RuntimeError):
                self.exchange.modify_grant = lambda grant: {**grant, **change}
                self.invoke()
        self.assertNotIn('FAILED', self.exchange.history)
        self.convert.assert_not_called()

    def test_only_expected_regional_s3_object_target_is_accepted(self):
        replacements = [TARGET.replace('https:', 'http:'), TARGET.replace('s3.', 'alt.'),
                        TARGET.replace(REGION, 'us-east-1'), TARGET.replace('https://', 'https://user@'),
                        TARGET.replace('.com/', '.com:444/'), TARGET + 'other/']
        for wrong in replacements:
            with self.subTest(wrong=wrong), self.assertRaisesRegex(RuntimeError, 'INVALID_TRANSFER_TARGET'):
                self.storage.check_target(wrong + ORIGINAL + SIGNATURE, ORIGINAL)
        self.storage.check_target(f'https://s3.{REGION}.amazonaws.com/{ROUTES.bucket}/{ORIGINAL}{SIGNATURE}', ORIGINAL)
        self.assertIsNone(NoRedirect().redirect_request(None, None, None, None, None, None))

    def test_presigned_url_lifetime_is_at_most_five_minutes(self):
        for expires in ['0', '301', '9999', '', '-1', '300&X-Amz-Expires=2']:
            with self.subTest(expires=expires), self.assertRaisesRegex(RuntimeError, 'INVALID_TRANSFER_SIGNATURE'):
                self.storage.check_target(TARGET + ORIGINAL + SIGNATURE.replace('Expires=300', 'Expires=' + expires), ORIGINAL)
        self.storage.check_target(TARGET + ORIGINAL + SIGNATURE.replace('Expires=300', 'Expires=1'), ORIGINAL)

    def test_missing_first_callback_recovers_immutable_winner_while_still_pending(self):
        self.exchange.objects[JOB.preview] = b'%PDF already staged'
        self.invoke()
        self.assertEqual(b'%PDF already staged', self.exchange.objects[JOB.extraction])
        self.convert.assert_not_called()

    def test_retry_with_failed_renderer_recovers_staged_pdf_after_lost_callback(self):
        self.exchange.drop_callback = 'before_commit'
        self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.assertFalse(self.exchange.ready)
        self.exchange.drop_callback = None
        self.convert.side_effect = InvalidDocument()
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.convert.assert_called_once()
        self.assertTrue(self.exchange.ready)
        self.assertFalse(self.exchange.failed)
        self.assertEqual(self.exchange.objects[JOB.preview], self.exchange.objects[JOB.extraction])

    def test_invalid_conversion_rechecks_for_concurrently_staged_winner(self):
        def lose_race(*args):
            self.exchange.objects[JOB.preview] = b'%PDF concurrent winner'
            raise InvalidDocument()
        self.convert.side_effect = lose_race
        self.assertEqual({'batchItemFailures': []}, self.invoke(COMMAND))
        self.assertTrue(self.exchange.ready)
        self.assertFalse(self.exchange.failed)
        self.assertEqual(b'%PDF concurrent winner', self.exchange.objects[JOB.extraction])

    def test_unknown_preview_existence_returns_failed_record_without_render_or_terminal_callback(self):
        for status in (403, 503):
            self.exchange.find_failure = status
            self.assertEqual({'batchItemFailures': [{'itemIdentifier': 'm1'}]}, self.invoke(COMMAND))
        self.convert.assert_not_called()
        self.assertFalse(self.exchange.ready)
        self.assertFalse(self.exchange.failed)

    def test_explicit_presigned_mode_fails_closed_and_never_calls_sdk(self):
        with patch('worker.boto3.client') as aws:
            with patch.dict('os.environ', {**ENV, 'DOCUMENT_PREVIEW_STORAGE_MODE': 'presigned',
                                           'DOCUMENT_PREVIEW_TRANSFER_TOKEN': TRANSFER_TOKEN}, clear=True):
                self.assertIsInstance(services()[1], Transfers)
            for mode, token in [('presigned', ''), ('direct', TRANSFER_TOKEN), ('invalid', ''), ('presigned', CALLBACK_TOKEN)]:
                with self.subTest(mode=mode), patch.dict('os.environ', {**ENV, 'DOCUMENT_PREVIEW_STORAGE_MODE': mode,
                            'DOCUMENT_PREVIEW_TRANSFER_TOKEN': token}, clear=True), self.assertRaises(ValueError):
                    services()
            aws.assert_not_called()
            with patch.dict('os.environ', ENV, clear=True):
                services()
            aws.assert_called_once()

    def test_bad_event_metadata_rejected_before_grant(self):
        for job in [replace(JOB, etag=ETAG), replace(JOB, size=1), replace(JOB, size=-1, etag=ETAG)]:
            with self.subTest(job=job), self.assertRaisesRegex(ValueError, 'INVALID_SOURCE_EVENT_METADATA'):
                JobStorage(self.storage, job)
        self.assertEqual([], self.exchange.history)
