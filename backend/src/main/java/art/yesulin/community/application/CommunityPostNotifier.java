package art.yesulin.community.application;

public interface CommunityPostNotifier {

    void notifyPublished(CommunityPostPublishedEvent event);
}
