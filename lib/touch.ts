// Phones and tablets (a finger, not a mouse). There, a tab opened before an await and sent to
// wa.me afterwards is left blank: the browser won't hand it to the WhatsApp app outside a tap.
// So on touch devices the link is shown as a button to tap instead (WhatsAppButtons, PortalLinkCard).
export function isTouchDevice(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}
