import { Suspense } from "react";
import { Placeholder } from "@/components/Placeholder";

async function StoryId({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <p>Story id: {id}</p>;
}

export default function StoryPage({ params }: PageProps<"/story/[id]">) {
  return (
    <Placeholder title="Story" purpose="A saved story under the speaker's name.">
      <Suspense fallback={<p>Loading story.</p>}>
        <StoryId params={params} />
      </Suspense>
    </Placeholder>
  );
}
