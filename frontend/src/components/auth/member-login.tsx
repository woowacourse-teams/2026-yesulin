"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { PRODUCER_LOGIN_PATH } from "@/features/auth/producer-navigation";
import { eventAuthLink, eventRegistrationReturnTo } from "@/features/auth/return-to";
import { storedEventRegistrationReturnTo } from "@/features/auth/social-login-return-to";
import { AuthShell } from "./auth-shell";
import { LoginForm } from "./login-form";

const subscribeToClientReady = () => () => {};

export function MemberLogin({ returnTo, localActorLogin, recoverEvent, children }: {
  readonly returnTo?: string;
  readonly localActorLogin: boolean;
  readonly recoverEvent: boolean;
  readonly children: ReactNode;
}) {
  const clientReady = useSyncExternalStore(subscribeToClientReady, () => true, () => false);
  const waiting = recoverEvent && !clientReady;
  let destination = returnTo;
  if (recoverEvent && clientReady) destination = storedEventRegistrationReturnTo();
  let description = "소셜 계정으로 로그인해 주세요.";
  if (eventRegistrationReturnTo(destination)) description = "처음 이용하면 소셜 로그인과 함께 가입돼요. 로그인 후 이벤트 신청서로 돌아갑니다.";
  const footer = !waiting && <>
    <span>기획사/제작사이신가요?</span>{" "}
    <Link href={eventAuthLink(PRODUCER_LOGIN_PATH, destination)} className="font-semibold text-brand hover:text-brand-strong hover:underline">이메일로 로그인</Link>
  </>;
  return <AuthShell fitViewport title="로그인" description={description} footer={footer}>
    {children}
    {!waiting && <LoginForm localActorLogin={localActorLogin} returnTo={destination} />}
  </AuthShell>;
}
