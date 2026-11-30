-- notify() is server-only (service role); links must be same-site paths.
revoke execute on function public.notify(uuid, text, text, text, text) from authenticated;
alter table public.notifications
  add constraint notifications_link_local check (link is null or link ~ '^/[^/\\]');
