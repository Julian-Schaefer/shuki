import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { AuthShell } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient, sessionQuery } from "@/lib/auth-client";

export const Route = createFileRoute("/forgot-password")({
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery);
    if (session) throw redirect({ to: "/" });
  },
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setPending(true);
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: "/reset-password",
    });
    setPending(false);
    if (error) {
      toast.error(error.message ?? "Something went wrong");
      return;
    }
    setSentTo(email);
  }

  return (
    <AuthShell
      footer={
        <Link to="/login" className="underline underline-offset-4">
          Back to sign in
        </Link>
      }
    >
      <CardHeader>
        <CardTitle>Reset password</CardTitle>
        <CardDescription>
          {sentTo ? (
            <>
              If an account exists for <span className="text-foreground">{sentTo}</span>, we sent it
              a link to choose a new password.
            </>
          ) : (
            "Enter your email and we'll send you a link to choose a new password."
          )}
        </CardDescription>
      </CardHeader>
      {!sentTo && (
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <Button type="submit" disabled={pending}>
              Send link
            </Button>
          </form>
        </CardContent>
      )}
    </AuthShell>
  );
}
