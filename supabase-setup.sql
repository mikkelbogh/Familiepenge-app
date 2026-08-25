-- Familiepenge: Supabase database + adgangskontrol
-- Kør HELE filen i Supabase > SQL Editor efter projektet er oprettet.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default 'Barn',
  role text not null default 'child' check (role in ('admin','child')),
  base_allowance numeric(10,2) not null default 125,
  created_at timestamptz not null default now()
);

create table if not exists public.task_bank (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  category text not null,
  name text not null,
  description text,
  unit text,
  type text,
  photo_requirement text,
  difficulty text,
  hourly_rate numeric(10,2) not null default 45,
  start_price numeric(10,2) not null default 5,
  sort_order integer not null default 0,
  active boolean not null default true
);

create table if not exists public.task_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.task_bank(id),
  area text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_minutes integer,
  before_photo_url text,
  after_photo_url text,
  calculated_amount numeric(10,2),
  approved_amount numeric(10,2),
  status text not null default 'active' check (status in ('active','pending','approved','rejected')),
  approved_at timestamptz,
  approved_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.deductions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(10,2) not null check (amount >= 0),
  note text,
  repeat_rule text not null default 'none' check (repeat_rule in ('none','weekly','monthly')),
  start_date date not null default current_date,
  end_date date,
  day_of_month integer check (day_of_month between 1 and 28),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,email,display_name,role,base_allowance)
  values(new.id,new.email,coalesce(new.raw_user_meta_data->>'display_name',split_part(new.email,'@',1)),'child',125)
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin');
$$;

alter table public.profiles enable row level security;
alter table public.task_bank enable row level security;
alter table public.task_logs enable row level security;
alter table public.deductions enable row level security;

drop policy if exists "profiles own or admin read" on public.profiles;
create policy "profiles own or admin read" on public.profiles for select using (id=auth.uid() or public.is_admin());
drop policy if exists "profiles admin update" on public.profiles;
create policy "profiles admin update" on public.profiles for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "task bank authenticated read" on public.task_bank;
create policy "task bank authenticated read" on public.task_bank for select to authenticated using (true);
drop policy if exists "task bank admin write" on public.task_bank;
create policy "task bank admin write" on public.task_bank for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "task logs own or admin read" on public.task_logs;
create policy "task logs own or admin read" on public.task_logs for select using (user_id=auth.uid() or public.is_admin());
drop policy if exists "task logs child insert" on public.task_logs;
create policy "task logs child insert" on public.task_logs for insert with check (user_id=auth.uid());
drop policy if exists "task logs child update own active pending" on public.task_logs;
create policy "task logs child update own active pending" on public.task_logs for update
using (user_id=auth.uid() and status in ('active','pending'))
with check (user_id=auth.uid() and status in ('active','pending'));
drop policy if exists "task logs admin update" on public.task_logs;
create policy "task logs admin update" on public.task_logs for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "deductions own or admin read" on public.deductions;
create policy "deductions own or admin read" on public.deductions for select using (user_id=auth.uid() or public.is_admin());
drop policy if exists "deductions admin write" on public.deductions;
create policy "deductions admin write" on public.deductions for all using (public.is_admin()) with check (public.is_admin());

insert into public.task_bank(code,category,name,description,unit,type,photo_requirement,difficulty,hourly_rate,start_price,sort_order,active)
values
('O01','Gulve','Støvsugning + grundig gulvvask','Støvsug grundigt og vask hele gulvet, inkl. kanter.','Pr. rum','Ekstra','Før + efter','2 – Normal',45.0,8.0,1,true),
('O02','Vinduer','Deep clean af vindue','Ruder, indvendige karme, over/under vindue, kanter og bundstykke.','Pr. vindue/område','Ekstra','Før + efter','3 – Krævende',60.0,12.0,2,true),
('O03','Køkken','Grundig afvaskning af køkkenelementer','Alle flader, skabslåger, sider og bordplade.','Køkken','Ekstra','Før + efter','3 – Krævende',60.0,15.0,3,true),
('O04','Køkken','Grundig ovnrens','Ovn rengøres grundigt indvendigt og relevante flader aftørres.','Ovn','Ekstra','Før + efter','4 – Ekstra krævende',80.0,20.0,4,true),
('O05','Køkken','Grundig køleskab + fryser','Indvendigt og udvendigt, hylder, låger og fryser.','Køleskab/fryser','Ekstra','Før + efter','3 – Krævende',60.0,15.0,5,true),
('O06','Gulve','Hurtig støvsugning','Hurtig, synlig støvsugning af gulv.','Pr. rum','Ekstra','Efter','1 – Let',30.0,5.0,6,true),
('O07','Tøj','Læg vasketøj sammen','Minimum 12 stykker foldes ordentligt.','Min. 12 stk.','Fast/ekstra','Efter','1 – Let',30.0,5.0,7,true),
('O08','Stue','Grundig rengøring af sofa','Støvsug og aftør under hynder, sider, bagpå og under sofa.','Sofa','Ekstra','Før + efter','2 – Normal',45.0,10.0,8,true),
('O09','Detaljer','Fodlister, paneler, dørkarme og døre','Aftør alle nævnte flader.','Pr. rum','Ekstra','Før + efter','2 – Normal',45.0,8.0,9,true),
('O10','Detaljer','Spindelvæv og støv i højde','Fjern ved lofthjørner, vindueskarme, kroge og kanter.','Pr. rum','Ekstra','Før + efter','2 – Normal',45.0,8.0,10,true),
('O11','Badeværelse','Afvaskning af badeværelsesmiljø','Flader, sider, kanter, skuffer, bordplade og hylder.','Badeværelse','Ekstra','Før + efter','2 – Normal',45.0,10.0,11,true),
('O12','Badeværelse','Afkalkning af brusekabine','Vægge, gulv, bruserør, slange, armatur og øvrige dele.','Brusekabine','Ekstra','Før + efter','4 – Ekstra krævende',80.0,15.0,12,true),
('O13','Badeværelse','Grundig toiletrengøring','Kumme, sider, under toilet, gulv rundt/foran/under, bræt og hængselkroge.','Toilet','Ekstra','Før + efter','4 – Ekstra krævende',80.0,15.0,13,true),
('O14','Badeværelse','Rens gulvafløb i bruser','Rens gulvafløb inkl. vandlås.','Afløb','Ekstra','Før + efter','4 – Ekstra krævende',80.0,15.0,14,true),
('O15','Vaskerum','Rens tørretumbler','Filter, støvsugning ved/i filter og rundt/under maskine, låge/kanter og kondensbeholder.','Tørretumbler','Ekstra','Før + efter','2 – Normal',45.0,8.0,15,true),
('O16','Trappe','Støvsug trappe','Støvsug trappen fra stue til første sal.','Trappe','Ekstra','Efter','1 – Let',30.0,5.0,16,true),
('O17','Detaljer','Afvask fluelort','Afvask fluelort på loft og stuk.','Område','Ekstra','Før + efter','2 – Normal',45.0,8.0,17,true),
('O18','Eget værelse','Ryd værelse helt op','Gulv frit; ting lagt sammen/hængt op/på plads; ingen affald eller opvask.','Værelse','Fast','Efter','1 – Let',30.0,0.0,18,true),
('O19','Eget værelse','Støvsug værelse grundigt','Inkl. under seng, lofthjørner for spindelvæv og vindueskarme.','Værelse','Fast','Efter','2 – Normal',45.0,0.0,19,true),
('O20','Eget værelse','Vask vindue og karme','Ruder/glas, karme indvendigt, kanter og bundstykker.','Værelse','Fast/periodisk','Før + efter','3 – Krævende',60.0,0.0,20,true),
('O21','Bil','Grundig indvendig bilrengøring','Støvsug og afvask sæder, dørpaneler, sæderygge og alle flader; fjern pletter, støv og fedtfingre.','Bil','Ekstra','Før + efter','3 – Krævende',60.0,15.0,21,true),
('O22','Rum','Afvask alle vægge og flader','Samtlige vægge/flader inkl. stikkontakter, tryk og afbrydere.','Pr. rum','Ekstra','Før + efter','3 – Krævende',60.0,12.0,22,true),
('O23','Rum','Afvask alt inventar','Alle hårde overflader: skabe, reoler, borde, stole, seng og sengeben.','Pr. rum','Ekstra','Før + efter','2 – Normal',45.0,10.0,23,true),
('O24','Udendørs','Fjerne ukrudt','Fjern ukrudt grundigt med rod så vidt muligt. Saml det fjernede ukrudt op og bortskaf det.','Område','Ekstra','Før + efter','2 – Normal',45.0,10.0,24,true)
on conflict (code) do update set
 category=excluded.category,name=excluded.name,description=excluded.description,unit=excluded.unit,type=excluded.type,
 photo_requirement=excluded.photo_requirement,difficulty=excluded.difficulty,hourly_rate=excluded.hourly_rate,
 start_price=excluded.start_price,sort_order=excluded.sort_order,active=excluded.active;

-- Storage til før/efter-billeder
insert into storage.buckets(id,name,public) values('task-photos','task-photos',false)
on conflict (id) do update set public=false;

drop policy if exists "authenticated upload own folder" on storage.objects;
create policy "authenticated upload own folder" on storage.objects for insert to authenticated
with check (bucket_id='task-photos' and (storage.foldername(name))[1]=auth.uid()::text);

drop policy if exists "authenticated view task photos" on storage.objects;
create policy "authenticated view task photos" on storage.objects for select to authenticated
using (
  bucket_id='task-photos'
  and (
    (storage.foldername(name))[1]=auth.uid()::text
    or public.is_admin()
  )
);

-- VIGTIGT EFTER DU HAR OPRETTET DIN EGEN BRUGER:
-- Erstat din e-mail her og kør linjen separat for at gøre dig til admin:
-- update public.profiles set role='admin', display_name='Mikkel', base_allowance=0 where email='DIN-EMAIL@EKSEMPEL.DK';
