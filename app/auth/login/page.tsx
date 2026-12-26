"use client";

import { LogIn, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import { SocialAuthButtons } from "@/app/auth/login/_components/buttons/social-auth-buttons";
import { EmailVerification } from "@/app/auth/login/_components/forms/email-verification";
import { ForgotPassword } from "@/app/auth/login/_components/forms/forgot-password";
import { SignInTab } from "@/app/auth/login/_components/tabs/sign-in-tab";
import { SignUpTab } from "@/app/auth/login/_components/tabs/sign-up-tab";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";
import { authClient } from "@/lib/auth/auth-client";

const TAB_VALUES = {
  SIGN_IN: "signin",
  SIGN_UP: "signup",
  EMAIL_VERIFICATION: "email-verification", // invisible
  FORGOT_PASSWORD: "forgot-password", // invisible
} as const;

const URL_TABS = [
  TAB_VALUES.SIGN_IN,
  TAB_VALUES.SIGN_UP,
  TAB_VALUES.FORGOT_PASSWORD,
] as const;

/** Tab values synced to the URL query parameter on the login page. */
type UrlTab = (typeof URL_TABS)[number];

/**
 * Main authentication entry point supporting multiple sign-in and sign-up methods.
 * Client-rendered page with tabbed interface for sign-in, sign-up, email verification, and password recovery.
 * Supports OAuth (GitHub, Discord), email/password with validation, and WebAuthn passkey authentication.
 * Security: Redirects authenticated users to home; handles email verification and 2FA delegation.
 *
 * @author Maruf Bepary
 * @see TwoFactorPage for TOTP/backup code challenges when 2FA is enabled
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [urlTab, setUrlTab] = useQueryState(
    "tab",
    parseAsStringLiteral(URL_TABS).withDefault(TAB_VALUES.SIGN_IN).withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [showEmailVerification, setShowEmailVerification] = useState(false);
  const selectedTab = showEmailVerification
    ? TAB_VALUES.EMAIL_VERIFICATION
    : urlTab;

  // Redirect authenticated users away from the auth flow.
  useEffect(() => {
    authClient.getSession().then((session) => {
      if (session.data != null) router.push(ROUTES.HOME.path);
    });
  }, [router]);

  /**
   * Switches to the email verification tab and stores the target email.
   * @param email Address that needs verification.
   */
  function openEmailVerificationTab(email: string) {
    setEmail(email);
    setShowEmailVerification(true);
  }

  /** Updates the active login tab, syncing URL-backed tabs while keeping email verification local. */
  function handleTabChange(next: string) {
    if (next === TAB_VALUES.EMAIL_VERIFICATION) {
      setShowEmailVerification(true);
      return;
    }
    if (!URL_TABS.includes(next as UrlTab)) return;
    setShowEmailVerification(false);
    setUrlTab(next as UrlTab);
  }

  return (
    <Tabs
      value={selectedTab}
      onValueChange={handleTabChange}
      className="mx-auto my-6 max-w-4xl px-4"
    >
      {(selectedTab === TAB_VALUES.SIGN_IN ||
        selectedTab === TAB_VALUES.SIGN_UP) &&
        env.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD && (
          <TabsList>
            <TabsTrigger
              value={TAB_VALUES.SIGN_IN}
              className="flex items-center"
            >
              <LogIn className="mr-2 h-4 w-4" />
              Sign In
            </TabsTrigger>
            <TabsTrigger
              value={TAB_VALUES.SIGN_UP}
              className="flex items-center"
            >
              <UserPlus className="mr-2 h-4 w-4" />
              Sign Up
            </TabsTrigger>
          </TabsList>
        )}
      <TabsContent value={TAB_VALUES.SIGN_IN}>
        <Card>
          <CardHeader className="text-2xl font-bold">
            <CardTitle>Sign In</CardTitle>
          </CardHeader>
          <CardContent>
            <SignInTab
              openEmailVerificationTab={openEmailVerificationTab}
              openForgotPassword={() =>
                handleTabChange(TAB_VALUES.FORGOT_PASSWORD)
              }
            />
          </CardContent>

          <Separator />

          <CardFooter className="flex flex-col gap-3">
            <SocialAuthButtons />
          </CardFooter>
        </Card>
      </TabsContent>

      <TabsContent value={TAB_VALUES.SIGN_UP}>
        <Card>
          <CardHeader className="text-2xl font-bold">
            <CardTitle>Sign Up</CardTitle>
          </CardHeader>
          <CardContent>
            <SignUpTab openEmailVerificationTab={openEmailVerificationTab} />
          </CardContent>

          <Separator />

          <CardFooter className="flex flex-col gap-3">
            <SocialAuthButtons />
          </CardFooter>
        </Card>
      </TabsContent>

      <TabsContent value={TAB_VALUES.EMAIL_VERIFICATION}>
        <Card>
          <CardHeader className="text-2xl font-bold">
            <CardTitle>Verify Your Email</CardTitle>
          </CardHeader>
          <CardContent>
            <EmailVerification email={email} />
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value={TAB_VALUES.FORGOT_PASSWORD}>
        <Card>
          <CardHeader className="text-2xl font-bold">
            <CardTitle>Forgot Password</CardTitle>
          </CardHeader>
          <CardContent>
            <ForgotPassword
              openSignInTab={() => handleTabChange(TAB_VALUES.SIGN_IN)}
            />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
