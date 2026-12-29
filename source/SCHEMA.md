# Data schema — version 4

All money is stored as integer cents (`Number.isSafeInteger`). Amounts are limited to ±999,999,999,999 cents
(the largest value the entry form accepts). Dates are `YYYY-MM-DD` strings that must be real calendar dates.
Validation is strict: required fields must be present, unknown fields are rejected, and every problem is
reported with its record number. Nothing is dropped or repaired silently.

```
{ version: 4,
  settings: { currency },            // workspace currency, one of PKR USD GBP EUR AED CAD
  accounts: [Account], invest: [Investment], ledger: [Transaction], loans: [Loan] }
```

## Account (added in version 3)
| field | rule |
|---|---|
| `id` | text, 1–100 chars, unique among accounts |
| `name` | text, 1–70 chars |
| `type` | `cash` `bank` `savings` `investment` `credit` |
| `currency` | supported code. Fixed once the account is created |
| `opening` | integer cents. `credit`: ≤ 0 (amount owed, entered as a positive number, stored negative). Other types: ≥ 0 |
| `openingDate` | effective date of the opening balance. Must be on or before `created` |
| `created` | date the account was added |
| `description` | optional. If present: text, 1–200 chars |
| `archived` | `true`/`false`. An archived account's balance (all transactions) must be exactly 0 |

The **current balance is never stored**. It is calculated (see Balances), so there is only one source of truth.

An account can't switch between `credit` and a non-credit type after creation, because that would flip the
meaning of its opening balance. Moving between the four non-credit types is allowed.

## Transaction (extended)
`{ id, name, type: Income|Expense|Transfer, date, amount (≥ 1 cent), account?, from?, to?, category? }`

- `category` (new in version 4): optional, only on an `Expense`. Text of 1–70 chars with no spaces around it.

- `Income` / `Expense`: optional `account`. No `from` or `to`.
- `Transfer`: no `account`. Either both `from` and `to`, or neither. Neither is allowed only for transfers
  recorded before accounts existed. New transfers must name both. `from` ≠ `to`.
- Every reference must name an existing account (archived accounts count, so history is preserved).
- Both sides of a transfer must use the same currency. No conversion is ever performed.
- A transaction can't be dated before the `openingDate` of any account it references.
- New transactions can't reference an archived account. An existing transaction keeps its archived reference,
  but can't be moved onto a different archived account.
- **Currency of a transaction:** its account's currency (for a transfer, the `from` account's), or the workspace
  currency if it references no account. Editing a transaction can't change its currency.

## Investment, Loan, repayment
Unchanged from version 2. These are always in the workspace currency.

## Balances
```
balance(account, asOf) = opening
  + Σ Income  with account = it          − Σ Expense with account = it
  + Σ Transfer with to = it              − Σ Transfer with from = it
  (only transactions dated on or before asOf. With no asOf, all transactions)
```
- One pass over the transactions computes every balance. Each transaction adds to only the accounts it names,
  once per side, so nothing can be counted twice. A transfer is one record, so both of its sides always change
  together (atomic). Every change is checked against the whole dataset before anything is modified.
- The dashboard uses balances as of today. The archive rule and the data check use all transactions.
- Credit accounts: a negative balance is money owed. Purchases are expenses, and paying the card is a transfer
  into it.

### Dashboard totals (active accounts, grouped by currency, never combined across currencies)
- **Available cash** = cash + bank + savings accounts. Each part is also shown on its own.
- **Investment accounts** = the cash held in investment accounts. Holdings on the Investments page are never
  added to account totals, and nothing sums the two, so investment assets aren't counted twice.
- **Credit owed** = −(sum of credit account balances).

## Workspace currency
New accounts default to it. It can change only while **no record depends on it**: no investments, no loans,
and no transactions without an account. Accounts and account-linked transactions carry their own currency, so
they don't lock it. Existing amounts are never converted or re-labelled.

## Deleting and archiving
- Deleting an account is refused while any transaction references it. Archive it instead.
- Archiving requires a balance of exactly 0. Reactivating is always allowed.
- A transaction on an archived account can't be deleted, because that would change the archived balance.
  Reactivate the account first. Every deletion is checked against the whole dataset before anything changes.
- Undo records the workspace currency of a deleted investment, loan or transaction without an account, and
  refuses to restore it under a different currency. The app keeps the workspace currency fixed while such an
  entry can be undone.

## Migrations
| from → to | change |
|---|---|
| 1 → 2 | top-level `currency` moved into `settings.currency` |
| 2 → 3 | adds `accounts: []`. Existing transactions are unchanged and remain valid with no account (old transfers become "transfers without accounts") |
| 3 → 4 | allows `category` on expenses. No record is changed |

Each step refuses data that already has the field it would add. Unknown fields are carried forward so
validation reports them. On load, older data is upgraded in memory and the original text is kept in the browser
under `finregret-tracker-v2-original-v<N>` (if a different copy is already there, under
`finregret-tracker-v2-original-v<N>-<timestamp>`). It is written to the main key only on the next save, and only
after that copy has been stored. Data from a
newer version is never modified.

## Backups
The backup envelope is unchanged (`format: financial-regret-simulator-backup`, `formatVersion: 1`). It carries
the full version 4 data: accounts, references, currencies, categories and all history. Backups and saved data from
versions 1 to 3 are upgraded on import. A version 4 backup can't be opened by an older copy of the app; it reports a
newer version and changes nothing.

## Importing from the Version 1 app
The older standalone app stores `{ mode, theme, sample, mine }` under the browser key `frs-v1`. That key is only
ever read. This is separate from Migrations above, whose "version 1" is an old format of *this* app's data.
`planLegacyImport` (model.js) builds the plan and `importLegacy` (ui.js) saves it. The schema is unchanged.

| Version 1 | here |
|---|---|
| `mine.cur` | `settings.currency` (never converted or relabelled) |
| `tx`: `id name type date amount` | `ledger`: ID `frsv1-tx-<id>`, same name, type and date, amount in minor units |
| `tx.cat` | not written to `category` on import. The original is kept in the import record (below), shown beside the entry and used by the category filter and the Regret Simulator. Editing and saving an expense stores it as `category` |
| `inv`: `id name type cost value date` | `invest`: ID `frsv1-inv-<id>`. Types `Gold` and `Savings scheme` become `Other`; the original type is kept in the import record and shown beside the entry |
| `loans`: `id name dir amount date` | `loans`: ID `frsv1-loans-<id>`, `dir` → `direction` |
| `loans.reps[]`: `amount date` | `payments[]`, same order. The repayment's internal `id` has no equivalent |
| `loans.fu` (last follow-up date) | `checked` = whole 15-day periods from the loan date to `fu` (0 if none), so the next reminder is the same |
| `sample` | never imported. Entries that aren't Version 1's built-in samples are listed for review |

- **Amounts:** the decimal point is moved in the number's shortest text form, using the currency's `MINOR_DIGITS`
  (2 for every supported currency). Amounts with more decimals are held for review, never rounded. Non-numbers,
  negatives, zero (except investment cost or value) and amounts above the limit are invalid.
- **Held records:** any problem withholds the whole record, including a loan with one bad repayment. Future dates,
  names over 70 characters, overpayments, repayments before the loan, unknown fields and shared IDs are all held.
- **Currency:** an unsupported currency (`SAR`, `INR`) blocks the import. A different currency also blocks it while
  the workspace currency is fixed; otherwise importing changes the workspace currency after explicit confirmation.
- **Transfers** become transfers without accounts, the form this schema already allows for older transfers.
- **Duplicates:** IDs are derived from Version 1's IDs, so an entry already here is skipped and never overwritten,
  including after a backup is restored elsewhere. An entry matching an existing one under another ID is held for review.
- **Import record:** `finregret-tracker-v2-v1-imported` holds `{ version: 1, entries: { <ID here>: <original Version 1 entry, or null> } }`.
  It is separate from the main data, so this schema is unchanged and backups don't include it. An entry in it that is no longer
  in the data was removed, so it is imported again only if you choose "Include removed entries". It is updated on load and after
  each import, so restoring a backup re-adds the IDs in that backup, and originals too if Version 1 still has matching entries.
  Undoing an import removes that import's entries from it. A damaged record is copied aside before a new one is started.
- **Saving:** a safety copy is stored as `finregret-tracker-v2-before-v1-import-<timestamp>` and read back before
  confirmation is asked. The combined dataset is checked, saved in one write, then read back and compared. If that
  fails, the previous data is put back.

## Display settings
Kept apart from the data above, never in backups, and safe to delete:
- `finregret-tracker-v2-theme`: `light`, `dark` or `system`.
- `finregret-tracker-v2-read-notices`: a list of the IDs of notifications that were read. An ID includes the details that
  matter (such as the follow-up date), so a changed situation shows as unread.
- `finregret-tracker-v2-simulator`: Regret Simulator settings, `{ category, currency, reduction, annual, years, wants }`.
  `annual` is in hundredths of a percent (1200 is 12%). An invalid value falls back to its default on its own.

## Regret Simulator calculation
Pure functions in whatif.js, never stored. `average` = eligible spending ÷ complete months (up to six, starting from the
currency's first entry), `monthly` = `average` × reduction %, each rounded to the nearest minor unit. Each month the running
value grows by `annual ÷ 12` and then `monthly` is added, in whole-number (BigInt) steps of 10⁻¹² of a minor unit. Growth is
the projected value less total contributions. A result too large to be exact is refused.
