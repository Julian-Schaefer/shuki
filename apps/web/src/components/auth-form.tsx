import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient, sessionQuery } from "@/lib/auth-client";
import { trpc } from "@/lib/trpc";

type Mode = "login" | "register";

/** Where the confirmation link lands; signs the user in or shows `?error=`. */
export const VERIFY_CALLBACK = "/login";

const LINK_ERRORS: Record<string, string> = {
  TOKEN_EXPIRED: "This confirmation link has expired. Sign in to get a new one.",
  INVALID_TOKEN: "This link is invalid or was already used. Sign in to get a new one.",
};

export function AuthShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center justify-center gap-2">
          <Logo className="size-7" />
          <span className="font-heading text-xl font-semibold">Shuki</span>
        </div>
        <Card>{children}</Card>
        {footer && <p className="text-center text-sm text-muted-foreground">{footer}</p>}
      </div>
    </div>
  );
}

export function AuthForm({
  mode,
  redirectTo,
  linkError,
}: {
  mode: Mode;
  redirectTo?: string;
  linkError?: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const info = useQuery(trpc.system.info.queryOptions());
  const [pending, setPending] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  const isRegister = mode === "register";
  const needsSetup = info.data?.needsSetup ?? false;
  const emailEnabled = info.data?.features.email ?? false;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    const { data, error } = isRegister
      ? await authClient.signUp.email({
          email,
          password,
          name: String(form.get("name")),
          callbackURL: VERIFY_CALLBACK,
        })
      : await authClient.signIn.email({ email, password, callbackURL: VERIFY_CALLBACK });
    setPending(false);
    if (error?.code === "EMAIL_NOT_VERIFIED") {
      setUnverifiedEmail(email);
      return;
    }
    if (error) {
      toast.error(error.message ?? "Something went wrong");
      return;
    }
    if (!data.token) {
      setUnverifiedEmail(email);
      return;
    }
    await queryClient.invalidateQueries();
    await queryClient.fetchQuery(sessionQuery);
    await navigate({ to: redirectTo ?? "/" });
  }

  if (unverifiedEmail) {
    return <CheckInbox email={unverifiedEmail} onBack={() => setUnverifiedEmail(null)} />;
  }

  return (
    <AuthShell
      footer={
        isRegister ? (
          <>
            Already have an account?{" "}
            <Link to="/login" className="underline underline-offset-4">
              Sign in
            </Link>
          </>
        ) : info.data?.registrationOpen ? (
          <>
            No account yet?{" "}
            <Link to="/register" className="underline underline-offset-4">
              Create one
            </Link>
          </>
        ) : null
      }
    >
      <CardHeader>
        <CardTitle>{isRegister ? "Create account" : "Sign in"}</CardTitle>
        <CardDescription>
          {isRegister && needsSetup
            ? "Welcome! The first account becomes the administrator of this instance."
            : isRegister
              ? "Start collecting your papers and notes."
              : "Welcome back to your library."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isRegister && info.data && !info.data.registrationOpen ? (
          <p className="text-sm text-muted-foreground">
            Registration is disabled on this instance. Ask your administrator for an account.
          </p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            {linkError && (
              <p className="border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {LINK_ERRORS[linkError] ?? "This link didn't work. Please try again."}
              </p>
            )}
            {isRegister && (
              <div className="grid gap-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" required autoComplete="name" />
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                {!isRegister && emailEnabled && (
                  <Link
                    to="/forgot-password"
                    className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </Link>
                )}
              </div>
              <Input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete={isRegister ? "new-password" : "current-password"}
              />
            </div>
            <Button type="submit" disabled={pending}>
              {isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>
        )}
      </CardContent>
    </AuthShell>
  );
}

function CheckInbox({ email, onBack }: { email: string; onBack: () => void }) {
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);

  async function resend() {
    setSending(true);
    const { error } = await authClient.sendVerificationEmail({
      email,
      callbackURL: VERIFY_CALLBACK,
    });
    setSending(false);
    if (error) {
      toast.error(error.message ?? "Could not send the email");
      return;
    }
    setResent(true);
    toast.success("Email sent again");
  }

  return (
    <AuthShell
      footer={
        <button type="button" onClick={onBack} className="underline underline-offset-4">
          Back to sign in
        </button>
      }
    >
      <CardHeader>
        <MailIcon className="mb-2 size-6 text-muted-foreground" />
        <CardTitle>Check your inbox</CardTitle>
        <CardDescription>
          We sent a confirmation link to <span className="text-foreground">{email}</span>. Open it
          to finish signing in.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Nothing there? Check your spam folder or send the email again.
        </p>
        <Button variant="outline" onClick={resend} disabled={sending || resent}>
          {resent ? "Sent" : "Resend email"}
        </Button>
      </CardContent>
    </AuthShell>
  );
}
