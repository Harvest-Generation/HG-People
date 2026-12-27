'use client';

// <!-- AGENT: FRONTEND -->
import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { selfSignUpAction } from './actions';

export function SelfSignupForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setIsLoading(true);
    try {
      const result = await selfSignUpAction(email, password);

      if ('error' in result) {
        setError(result.error);
        return;
      }

      if (result.redirectTo) {
        window.location.href = result.redirectTo;
        return;
      }

      setMessage(
        'Check your email to verify your account. Your imported church profile will be linked after verification.'
      );
    } catch {
      setError('Unable to create your account. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="hg-rise w-full max-w-md rounded-3xl bg-white">
      <CardHeader className="space-y-2 px-5 pt-6 sm:px-9 sm:pt-8">
        <div className="text-xs font-semibold text-emerald-700">
          Profile access
        </div>
        <CardTitle className="text-[1.75rem] font-semibold tracking-[-0.024em]">
          Create your account
        </CardTitle>
        <CardDescription>
          Use the same email your church has on your imported profile.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 pb-6 sm:px-9 sm:pb-8">
        {message ? (
          <div className="space-y-5 text-center">
            <p className="rounded-2xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-800">
              {message}
            </p>
            <Link href="/login" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="self-email">Email</Label>
              <Input
                id="self-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="self-password">Password</Label>
              <Input
                id="self-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="self-confirm-password">Confirm password</Label>
              <Input
                id="self-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            {error && <p className="text-center text-sm font-medium text-destructive">{error}</p>}
            <Button
              type="submit" size="lg"
              disabled={isLoading} className="w-full"
            >
              {isLoading ? 'Creating account…' : 'Create account'}
            </Button>
            <p className="text-center text-xs leading-5 text-muted-foreground">
              Staff and church owners should use their private invitation link.
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
