import { createFileRoute, Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { AuthShell } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/reset-password")({
  validateSearch: z.object({ token: z.string().optional(), error: z.string().optional() }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token, error: linkError } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("password"));
    if (newPassword !== String(form.get("confirm"))) {
      toast.error("The passwords don't match");
      return;
    }
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword, token });
    setPending(false);
    if (error) {
      toast.error(error.message ?? "Something went wrong");
      return;
    }
    toast.success("Password changed. Sign in with your new password.");
    await navigate({ to: "/login", search: {} });
  }

  const valid = Boolean(token) && !linkError;

  return (
    <AuthShell
      footer={
        <Link to={valid ? "/login" : "/forgot-password"} className="underline underline-offset-4">
          {valid ? "Back to sign in" : "Request a new link"}
        </Link>
      }
    >
      <CardHeader>
        <CardTitle>Choose a new password</CardTitle>
        <CardDescription>
          {valid
            ? "You'll be signed out on all other devices."
            : "This link is invalid or has expired."}
        </CardDescription>
      </CardHeader>
      {valid && (
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirm">Repeat password</Label>
              <Input
                id="confirm"
                name="confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            <Button type="submit" disabled={pending}>
              Change password
            </Button>
          </form>
        </CardContent>
      )}
    </AuthShell>
  );
}
