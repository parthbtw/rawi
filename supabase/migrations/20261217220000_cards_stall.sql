-- Stall cards. A stall card is a Voice card made for a family business or a
-- stall: the owner records up to 60 seconds about the business, and the card
-- leads with the business name and what it sells. It is the same table and
-- the same bucket as every Voice card, so the caps, the consent row, the
-- private delete link and the audio rules stay as they are.
--
-- On a stall card, speaker_name holds the business or stall name (the name
-- the card shows), and the new column offer holds what it sells or makes.
-- kind tells the two kinds apart. A card made before this migration reads
-- as a person card through the default, and no existing value changes.
--
-- Additive only: two new columns and one check. Row level security and the
-- grants of 20261214010000_cards_voice_cards.sql cover the new columns, so
-- the public keys still cannot read or write the table. The columns are
-- defined in docs/contract.md section 2.5.

alter table public.voice_cards
  add column kind text not null default 'person'
    check (kind in ('person', 'stall')),
  add column offer text
    check (offer is null or char_length(btrim(offer)) between 1 and 80),
  add constraint voice_cards_stall_offer_check
    check ((kind = 'stall') = (offer is not null));

comment on column public.voice_cards.kind is
  'person: a card about the speaker. stall: a card for a family business or a stall, whose speaker_name is the business or stall name.';
comment on column public.voice_cards.offer is
  'For a stall card, what the business sells or makes, in a few words. Null on a person card.';
