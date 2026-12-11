/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import * as React from "react";
import {
  Controller,
  FieldValues,
  UseFormReturn,
  FormProvider,
  useFormContext,
} from "react-hook-form";
import { cn } from "@/lib/utils";

interface FormFieldContextValue {
  name: string;
}

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null);

// Supports both <Form form={form}> and standard shadcn <Form {...form}>
export function Form<T extends FieldValues = FieldValues>({
  children,
  form,
  ...rest
}: React.PropsWithChildren<{ form?: UseFormReturn<T> } & Record<string, any>>) {
  if (form) {
    return <FormProvider {...form}>{children}</FormProvider>;
  }
  if (rest && typeof rest.handleSubmit === "function" && rest.control) {
    return <FormProvider {...(rest as unknown as UseFormReturn<T>)}>{children}</FormProvider>;
  }
  return <>{children}</>;
}

export const FormField = <T extends FieldValues>({
  control,
  name,
  render,
}: {
  control: any;
  name: keyof T;
  render: (props: { field: any }) => React.ReactElement;
}) => {
  return (
    <FormFieldContext.Provider value={{ name: name as string }}>
      <Controller
        control={control}
        name={name as string}
        render={({ field }) => render({ field })}
      />
    </FormFieldContext.Provider>
  );
};

export const FormItem = ({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("space-y-2", className)} {...props}>
    {children}
  </div>
);

export const FormLabel = ({
  children,
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className={cn("text-sm font-medium text-foreground", className)} {...props}>
    {children}
  </label>
);

export const FormControl = ({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex w-full flex-col space-y-1", className)} {...props}>
    {children}
  </div>
);

export const FormMessage = ({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) => {
  const fieldContext = React.useContext(FormFieldContext);
  const formContext = useFormContext();

  let errorMessage: string | undefined;
  if (fieldContext?.name && formContext?.getFieldState) {
    const fieldState = formContext.getFieldState(fieldContext.name, formContext.formState);
    if (fieldState.error?.message) {
      errorMessage = String(fieldState.error.message);
    }
  }

  const body = children ?? errorMessage;
  if (!body) return null;

  return (
    <p className={cn("text-sm text-red-400", className)} {...props}>
      {body}
    </p>
  );
};

export type FormComponents = {
  Form: typeof Form;
  FormField: typeof FormField;
  FormItem: typeof FormItem;
  FormLabel: typeof FormLabel;
  FormControl: typeof FormControl;
  FormMessage: typeof FormMessage;
};
