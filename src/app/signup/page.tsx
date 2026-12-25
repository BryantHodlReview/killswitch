import { AuthForm } from "@/components/AuthForm";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export default function SignupPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap auth-shell">
        <AuthForm mode="signup" />
      </main>
      <SiteFooter />
    </>
  );
}
