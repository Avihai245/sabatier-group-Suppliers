// Supplier-facing pages (onboarding, portal, signing, uploads, email approvals): no internal sidebar.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen">{children}</div>;
}
