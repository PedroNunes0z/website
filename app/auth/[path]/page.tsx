import "@neondatabase/auth/ui/css";
import { AuthView } from "@neondatabase/auth/react/ui";

export default async function AuthPage({ params }: { params: Promise<{ path: string }> }) {
  const { path } = await params;
  return (
    <main className="shell auth-page">
      <AuthView path={path} />
    </main>
  );
}
