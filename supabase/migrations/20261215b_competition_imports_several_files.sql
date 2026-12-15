-- Competitions: one import can hold several files (results are often one PDF
-- per round: 3 rounds, a semi-final and a final make 5 PDFs for one category).
-- source_path keeps the first file (older imports, erase lists unchanged:
-- every file sits under the dancer's own folder); source_paths lists them all
-- when there are several. competition-marks-import reads them as one document.
-- Rollback: alter table public.competition_imports drop column source_paths;
begin;

alter table public.competition_imports
  add column if not exists source_paths text[]
    check (source_paths is null or cardinality(source_paths) between 2 and 10);

commit;
