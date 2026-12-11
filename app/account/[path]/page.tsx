import "@neondatabase/auth/ui/css";
import { AccountView } from "@neondatabase/auth/react/ui";

export default async function AccountPage({ params }: { params: Promise<{ path: string }> }) {
  const { path } = await params;
  return (
    <main className="shell auth-page">
      <AccountView path={path} />
    </main>
  );
}
