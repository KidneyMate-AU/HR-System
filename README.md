This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Local Supabase

Ports are in the 553xx range (API 55321, DB 55322, Studio 55323, Inbucket 55324) so this project can run next to other local Supabase stacks.

```bash
supabase start        # first run pulls images
supabase db reset     # applies migrations + seed.sql
supabase test db      # pgTAP RLS and rate-limit tests
```

### Local test accounts

Dev-only values created by `supabase/seed.sql`. Never use these outside a local database.

| Role | Username | Email | Password | Status |
|---|---|---|---|---|
| Admin (TOTP secret `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`) | KidneyMateAdmin | admin@kidneymate.test | DevAdminPassword!1 | active |
| Employee EMP001, Development | JohnSmith | john.smith@kidneymate.test | DevEmployeePassword!1 | active |
| Employee EMP002, UX Design | JaneDoe | jane.doe@kidneymate.test | DevEmployeePassword!1 | suspended |
