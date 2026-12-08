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
    <Card className="hg-rise w-full max-w-md rounded-2xl border-[#e3e8e2] bg-white shadow-[0_24px_48px_-32px_rgba(15,42,30,0.35)]">
      <CardHeader className="space-y-2 px-7 pt-8 text-left sm:px-9">
        <div className="text-[15px] text-[#047857]">Welcome back</div>
        <CardTitle className="text-3xl font-normal tracking-[-0.02em] text-[#0f1f17]">Sign in to People</CardTitle>
        <CardDescription className="text-base text-[#4a5a51]">
          {loginMethod === 'magic_link' 
            ? "Enter your church email and we'll send you a magic link."
            : "Enter your church email and password to sign in."}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-7 pb-8 sm:px-9">
        {success ? (
          <div className="text-center py-6 space-y-4">
            <div className="text-emerald-600 bg-emerald-100 rounded-full h-12 w-12 flex items-center justify-center mx-auto mb-4">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-lg font-medium text-foreground">Check your email</p>
            <p className="text-muted-foreground">A sign-in link is on its way to {email}.</p>
            <Button variant="outline" onClick={() => setSuccess(false)} className="mt-4 h-11 rounded-[10px]">
              Back to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-[15px] font-medium text-[#0f1f17]">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@harvestgen.org"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-12 w-full rounded-[10px] border-[#c3cdc6] text-base"
                />
              </div>

              {loginMethod === 'password' && (
                <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                  <Label htmlFor="password" className="text-[15px] font-medium text-[#0f1f17]">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-12 w-full rounded-[10px] border-[#c3cdc6] text-base"
                  />
                </div>
              )}
            </div>

            {error && <div role="alert" className="rounded-[10px] border border-[#f5d0a9] bg-[#fff7ed] px-3 py-2.5 text-sm text-[#9a3412]">{error}</div>}
            
            <Button type="submit" className="h-12 w-full rounded-[10px] bg-[#047857] text-base font-medium text-white transition-[background-color,transform] hover:bg-[#065f46] active:scale-[.98]" disabled={isLoading || !email || (loginMethod === 'password' && !password)}>
              {isLoading ? 'Signing in…' : loginMethod === 'magic_link' ? 'Send magic link' : 'Sign in'}
            </Button>

            <div className="text-center pt-2 space-y-3">
              <Button
                type="button"
                variant="link"
                className="text-sm text-muted-foreground hover:text-foreground p-0 h-auto"
                onClick={() => {
                  setLoginMethod(prev => prev === 'magic_link' ? 'password' : 'magic_link');
                  setError(null);
                }}
              >
                {loginMethod === 'magic_link' ? 'Sign in with password instead' : 'Sign in with magic link instead'}
              </Button>
              <div className="text-sm text-muted-foreground mt-4">
                Don&apos;t have an account?{' '}
                <Link href="/signup" className="font-medium text-[#047857] hover:underline">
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
