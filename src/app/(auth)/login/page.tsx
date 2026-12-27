'use client';

import { useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import { loginWithPasswordAction } from './actions';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loginMethod, setLoginMethod] = useState<'magic_link' | 'password'>('password');

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setSuccess(false);

    try {
      if (loginMethod === 'magic_link') {
        const { error: signInError } = await supabase.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          }
        });

        if (signInError) {
          setError(signInError.message);
        } else {
          setSuccess(true);
        }
      } else {
        const res = await loginWithPasswordAction(email, password);

        if (res.error) {
          setError(res.error);
        } else {
          // Full navigation ensures the newly issued session cookie is sent.
          window.location.href = res.redirectTo || '/account';
        }
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="hg-rise w-full max-w-md rounded-3xl bg-white">
      <CardHeader className="space-y-2 px-5 pt-6 sm:px-9 sm:pt-8 text-left">
        <div className="text-[15px] text-primary">Welcome back</div>
        <CardTitle className="text-[1.75rem] font-semibold tracking-[-0.024em] text-foreground">Sign in to People</CardTitle>
        <CardDescription className="text-base text-muted-foreground">
          {loginMethod === 'magic_link' 
            ? "Enter your church email and we'll send you a magic link."
            : "Enter your church email and password to sign in."}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 pb-6 sm:px-9 sm:pb-8">
        {success ? (
          <div className="text-center py-6 space-y-4">
            <div className="text-emerald-600 bg-emerald-100 rounded-full h-12 w-12 flex items-center justify-center mx-auto mb-4">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-lg font-medium text-foreground">Check your email</p>
            <p className="text-muted-foreground">A sign-in link is on its way to {email}.</p>
            <Button variant="outline" onClick={() => setSuccess(false)} className="mt-4">
              Back to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-[15px] font-medium text-foreground">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@harvestgen.org"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required className="w-full"
                />
              </div>

              {loginMethod === 'password' && (
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-[15px] font-medium text-foreground">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required className="w-full"
                  />
                </div>
              )}
            </div>

            {error && <div role="alert" className="rounded-xl bg-(--attention-bg) px-3.5 py-2.5 text-sm text-(--attention)">{error}</div>}
            
            <Button type="submit" size="lg" className="w-full" disabled={isLoading || !email || (loginMethod === 'password' && !password)}>
              {isLoading ? 'Signing in…' : loginMethod === 'magic_link' ? 'Send magic link' : 'Sign in'}
            </Button>

            <div className="pt-1 text-center">
              <Button
                type="button"
                variant="link" className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setLoginMethod(prev => prev === 'magic_link' ? 'password' : 'magic_link');
                  setError(null);
                }}
              >
                {loginMethod === 'magic_link' ? 'Sign in with password instead' : 'Sign in with magic link instead'}
              </Button>
              <div className="text-sm text-muted-foreground">
                Don&apos;t have an account?{' '}
                <Link href="/signup" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
                  Sign up
                </Link>
              </div>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
