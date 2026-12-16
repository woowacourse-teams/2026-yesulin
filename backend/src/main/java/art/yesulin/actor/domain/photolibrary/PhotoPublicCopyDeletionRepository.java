package art.yesulin.actor.domain.photolibrary;

import java.util.Collection;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

public interface PhotoPublicCopyDeletionRepository extends JpaRepository<PhotoPublicCopyDeletion, Long> {

    boolean existsByObjectKey(String objectKey);

    List<PhotoPublicCopyDeletion> findAllByOrderByIdAsc(Pageable pageable);

    @Transactional
    @Modifying
    @Query("delete from PhotoPublicCopyDeletion deletion where deletion.objectKey in :objectKeys")
    int removeByObjectKeys(Collection<String> objectKeys);
}
