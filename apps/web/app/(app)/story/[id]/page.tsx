import { notFound } from "next/navigation";
import { StoryScreen } from "@/components/app/StoryScreen";
import { samplesBaseUrl } from "@/lib/app/config";
import { STORIES, storyById } from "@/lib/stories";

// Every built-in story is built ahead, so it opens at once.
export function generateStaticParams() {
  return STORIES.map((story) => ({ id: story.id }));
}

export default async function StoryPage({ params }: PageProps<"/story/[id]">) {
  const { id } = await params;
  const story = storyById(decodeURIComponent(id));
  if (!story) notFound();
  return <StoryScreen id={story.id} samplesBaseUrl={samplesBaseUrl()} />;
}
