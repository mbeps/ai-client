"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { ROUTES } from "@/config/routes";
import { authClient } from "@/lib/auth/auth-client";
import { totpSchema } from "@/schemas/auth/totp";
import type { TotpFormData } from "@/types/schemas/auth/totp";

/**
 * Primary two-factor authentication form that accepts a 6-digit TOTP code from an authenticator app.
 * Provides time-based one-time password verification as the default 2FA method with fallback to backup codes.
 * Validates input with Zod schema, calls `authClient.twoFactor.verifyTotp` on submit,
 * and redirects to home on success. Includes loading state and error toast notifications.
 *
 * @author Maruf Bepary
 * @see BackupCodeTab for the 2FA backup verification method
 */
export function TotpForm() {
  const router = useRouter();
  const form = useForm<TotpFormData>({
    resolver: zodResolver(totpSchema),
    defaultValues: {
      code: "",
    },
  });

  const { isSubmitting } = form.formState;

  /**
   * Verifies the provided TOTP code and redirects to the home page on success.
   * @param data Form payload containing the 6-digit code.
   */
  async function handleTotpVerification(data: TotpFormData) {
    await authClient.twoFactor.verifyTotp(data, {
      onError: (error) => {
        toast.error(error.error.message || "Failed to verify code");
      },
      onSuccess: () => {
        router.push(ROUTES.HOME.path);
      },
    });
  }

  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={form.handleSubmit(handleTotpVerification)}
      >
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Code</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button type="submit" disabled={isSubmitting} className="w-full">
          <LoadingSwap isLoading={isSubmitting}>
            <div className="flex items-center">
              <Check className="mr-2 h-4 w-4" />
              Verify
            </div>
          </LoadingSwap>
        </Button>
      </form>
    </Form>
  );
}
