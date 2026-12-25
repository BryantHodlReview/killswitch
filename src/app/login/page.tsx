import { AuthForm } from "@/components/AuthForm";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export default function LoginPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap auth-shell">
        <AuthForm mode="login" />
      </main>
      <SiteFooter />
    </>
  );
}
