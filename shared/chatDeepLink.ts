export function parseChatDeepLink(url: string | null | undefined): { roomId: string | null } | null {
  if (!url) return null;
  const match = url.match(/^(?:oakawol|reshape):\/\/?\/?chat(?:\?([^#]*))?(?:#.*)?$/i);
  if (!match) return null;
  const params = new URLSearchParams(match[1] || '');
  const roomId = params.get('roomId');
  return {
    roomId: roomId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(roomId)
      ? roomId
      : null,
  };
}
