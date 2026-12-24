"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { User } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { authClient } from "@/lib/auth/auth-client";
import { profileUpdateSchema } from "@/schemas/user/profile-update";
import type { ProfileUpdateFormData } from "@/types/schemas/user/profile-update";

/**
 * React Hook Form-based form for updating user profile name with real-time validation.
 * Name field is editable; email is displayed but immutable. Submits via Better Auth.
 *
 * @author Maruf Bepary
 */
export function ProfileUpdateForm({
  user,
}: {
  user: {
    email: string;
    name: string;
  };
}) {
  const router = useRouter();
  const form = useForm<ProfileUpdateFormData>({
    resolver: zodResolver(profileUpdateSchema),
    defaultValues: {
      name: user.name,
    },
  });

  const { isSubmitting } = form.formState;

  /**
   * Submits the profile update request to Better Auth and refreshes the page on success.
   */
  async function handleProfileUpdate(data: ProfileUpdateFormData) {
    const { error } = await authClient.updateUser({
      name: data.name,
    });

    if (error) {
      toast.error(error.message || "Failed to update profile");
    } else {
      toast.success("Profile updated successfully");
      router.refresh();
    }
  }

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit(handleProfileUpdate)}
      >
        <div className="flex flex-col items-start gap-4 md:flex-row">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem className="w-full flex-1">
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="John Doe" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid w-full flex-1 gap-2">
            <Label>Email</Label>
            <Input value={user.email} disabled />
            <p className="text-muted-foreground text-xs">
              Email address cannot be changed.
            </p>
          </div>
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full md:w-auto md:self-end"
        >
          <LoadingSwap isLoading={isSubmitting}>
            <div className="flex items-center">
              <User className="mr-2 h-4 w-4" />
              Update Profile
            </div>
          </LoadingSwap>
        </Button>
      </form>
    </Form>
  );
}
