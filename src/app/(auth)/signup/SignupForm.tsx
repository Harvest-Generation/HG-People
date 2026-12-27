'use client';

// <!-- AGENT: FRONTEND -->
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { startNavigationProgress } from '@/lib/navigation-progress';
import { signUpAction } from './actions';

interface SignupFormProps {
  churchName: string;
  email: string;
  invitationToken: string;
}

export function SignupForm({
  churchName,
  email,
  invitationToken,
}: SignupFormProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<
    'male' | 'female' | 'other' | 'prefer_not_to_say' | ''
  >('');
  const [birthdate, setBirthdate] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const router = useRouter();

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    setSuccess(null);

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      setIsLoading(false);
      return;
    }

    try {
      const result = await signUpAction(invitationToken, password, {
        firstName,
        lastName,
        phone,
        gender: gender || undefined,
        birthdate,
      });

      if ('error' in result) {
        setError(result.error);
      } else if (result.redirectTo) {
        window.location.href = result.redirectTo;
      } else {
        setSuccess('Check your email to verify the account and accept the invitation.');
        setTimeout(() => {
          startNavigationProgress();
          router.push('/login');
        }, 2500);
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="hg-rise w-full max-w-xl rounded-3xl bg-white">
      <CardHeader className="space-y-2 px-5 pt-6 sm:px-9 sm:pt-8 text-left">
        <div className="text-xs font-semibold text-emerald-700">
          You&apos;re invited
        </div>
        <CardTitle className="text-[1.75rem] font-semibold tracking-[-0.024em] text-foreground">
          Join {churchName}
        </CardTitle>
        <CardDescription className="text-muted-foreground text-base">
          Create your account and tell us a little about yourself.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 pb-6 sm:px-9 sm:pb-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="firstName" className="text-foreground font-medium">
                First name
              </Label>
              <Input
                id="firstName"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                required
                maxLength={100}
                autoComplete="given-name" className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName" className="text-foreground font-medium">
                Last name
              </Label>
              <Input
                id="lastName"
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                required
                maxLength={100}
                autoComplete="family-name" className="w-full"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email" className="text-foreground font-medium">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              value={email}
              readOnly className="w-full"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phone" className="text-foreground font-medium">
                Phone <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={50}
                autoComplete="tel" className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="birthdate" className="text-foreground font-medium">
                Birthdate <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="birthdate"
                type="date"
                value={birthdate}
                onChange={(event) => setBirthdate(event.target.value)}
                max={new Date().toISOString().slice(0, 10)}
                autoComplete="bday" className="w-full"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="gender" className="text-foreground font-medium">
              Gender <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Select
              value={gender}
              onValueChange={(value) =>
                setGender(
                  value as
                    | 'male'
                    | 'female'
                    | 'other'
                    | 'prefer_not_to_say'
                )
              }
            >
              <SelectTrigger id="gender" className="w-full">
                <SelectValue placeholder="Select gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">Male</SelectItem>
                <SelectItem value="female">Female</SelectItem>
                <SelectItem value="other">Other</SelectItem>
                <SelectItem value="prefer_not_to_say">
                  Prefer not to say
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="password" className="text-foreground font-medium">
              Password
            </Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={8}
              autoComplete="new-password" className="w-full"
            />
          </div>
          <div className="space-y-2">
            <Label
              htmlFor="confirmPassword"
              className="text-foreground font-medium"
            >
              Confirm password
            </Label>
            <Input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              minLength={8}
              autoComplete="new-password" className="w-full"
            />
          </div>

          {error && (
            <div className="text-sm font-medium text-destructive text-center">
              {error}
            </div>
          )}
          {success && (
            <div className="text-sm font-medium text-primary text-center">
              {success}
            </div>
          )}

          <Button
            type="submit" size="lg" className="w-full"
            disabled={
              isLoading ||
              !firstName.trim() ||
              !lastName.trim() ||
              password.length < 8 ||
              !confirmPassword
            }
          >
            {isLoading ? 'Creating account...' : 'Create account'}
          </Button>

          <div className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline"
            >
              Sign in
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
