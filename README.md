# CertVault (web core)

## Setup
1. Create a Supabase project and run migrations `001_init.sql` through `004_profiles_schema_alignment.sql` in order in the SQL editor. Migration 004 aligns older profile installations to the existing `id`, `phone_number`, and `avatar_url` columns without replacing profile data.
2. In Auth > URL Configuration, set the Site URL and redirect URLs (localhost:5173 and your Vercel URL).
3. Copy `.env.example` to `.env`; add the project URL and anon key (never the service role key).
4. `npm install`, then `npm run dev`.

## Deploy on Vercel
Import the repo, choose the Vite preset, add both VITE_ variables, deploy.

## Included
Email auth and password reset, multi-image upload, categories, title search, private storage with RLS,
page preview/add/remove/reorder/rotate, PDF download and share, rename, soft delete and restore.

Uploads support four-corner perspective crop, brightness, contrast, grayscale and rotation; originals are kept.
Migration 003 configures the private profile image bucket. Migration 004 creates or aligns the existing profile table with row-level security and keeps profile images private. Certificate tables and the existing certificate storage bucket are unchanged.

PDF Studio: combine selected certificates, reorder, rotate, remove, A4/Letter/original size, cover, page numbers, compression, download and share.

## Not built yet
Android app and GitHub Actions; in-app camera scanner, automatic edge detection, sharpness and scan filters, re-crop after saving; OCR; folders;
touch drag-and-drop, bookmarks, saved arrangements, sharing history; application packs,
portfolio, timeline; share links; duplicate and quality checks; backup; sessions,
storage usage, data export, account deletion; automated tests.

## Test before real use
Never run against a live Supabase project. With two accounts, confirm neither can read the other's data or files.
