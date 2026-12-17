import { StoryScreen } from "@/components/app/StoryScreen";

// A link to a story that is not here gets Rawi's own page, in the app's
// language, in place of the framework's plain English one.
export default function StoryNotFound() {
  return <StoryScreen id={null} samplesBaseUrl={null} />;
}
