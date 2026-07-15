import { Suspense } from "react";

import { ChatView } from "@/app/chat/chat-view";

// Next.js requires a default export for pages — the one allowed exception
// to the named-exports rule.
export default function ChatPage(): React.ReactElement {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center text-zinc-400">
          Loading…
        </div>
      }
    >
      <ChatView />
    </Suspense>
  );
}
