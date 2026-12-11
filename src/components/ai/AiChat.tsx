"use client";
// Placeholder — implemented by the analytics/settings module (Payrail AI assistant drawer).
export function AiChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <div className="fixed inset-0 z-50" onClick={onClose} />;
}
