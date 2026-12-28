alter table public.certificates add column issuer text not null default '', add column issued_on date, add column favourite boolean not null default false;
alter table public.pages add column original_path text check(original_path like user_id::text||'/%');
