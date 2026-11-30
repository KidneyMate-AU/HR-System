"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Popover } from "@base-ui/react/popover";
import { BellIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications/actions";
import type { NotificationFeed } from "@/lib/notifications/queries";

const POLL_MS = 60_000;

export function NotificationBell() {
  const [feed, setFeed] = useState<NotificationFeed>({ unread: 0, items: [] });

  const [open, setOpen] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await fetchNotifications();
      if (mine === seq.current) setFeed(next); // drop stale responses
    } catch {
      // keep the last feed; the next poll retries
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      void refresh();
      timer = setInterval(() => void refresh(), POLL_MS);
    };
    const stop = () => clearInterval(timer);
    const onVisibility = () => {
      stop();
      if (!document.hidden) start();
    };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const readOne = async (id: string) => {
    await markNotificationRead(id);
    await refresh();
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={feed.unread ? `Notifications, ${feed.unread} unread` : "Notifications"}
          />
        }
      >
        <BellIcon aria-hidden />
        {feed.unread > 0 && (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] leading-4 font-medium text-white"
          >
            {feed.unread > 99 ? "99+" : feed.unread}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="w-80 max-w-[calc(100vw-2rem)] rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <Popover.Title className="text-sm font-semibold">Notifications</Popover.Title>
              <Button
                variant="ghost"
                size="sm"
                disabled={feed.unread === 0}
                onClick={async () => {
                  await markAllNotificationsRead();
                  await refresh();
                }}
              >
                Mark all read
              </Button>
            </div>
            {feed.items.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">No notifications.</p>
            ) : (
              <ul className="max-h-96 overflow-y-auto">
                {feed.items.map((n) => {
                  const body = (
                    <>
                      <span className={n.read_at ? "text-muted-foreground" : "font-medium"}>{n.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {new Date(n.created_at).toLocaleString()}
                      </span>
                    </>
                  );
                  const cls = "flex w-full gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted outline-none";
                  return (
                    <li key={n.id} className="border-b last:border-b-0">
                      {n.link ? (
                        <Link href={n.link} className={cls} onClick={() => void readOne(n.id)}>
                          <span>{body}</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          className={cls}
                          onClick={() => {
                            setOpen(false);
                            void readOne(n.id);
                          }}
                        >
                          <span>{body}</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
