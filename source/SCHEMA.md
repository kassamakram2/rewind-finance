# Data schema — version 3

All money is stored as integer cents (`Number.isSafeInteger`). Amounts are limited to ±999,999,999,999 cents
(the largest value the entry form accepts). Dates are `YYYY-MM-DD` strings that must be real calendar dates.
Validation is strict: required fields must be present, unknown fields are rejected, and every problem is
reported with its record number. Nothing is dropped or repaired silently.

```
{ version: 3,
  settings: { currency },            // workspace currency, one of PKR USD GBP EUR AED CAD
  accounts: [Account], invest: [Investment], ledger: [Transaction], loans: [Loan] }
```

## Account (new in version 3)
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
`{ id, name, type: Income|Expense|Transfer, date, amount (≥ 1 cent), account?, from?, to? }`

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

## Migrations
| from → to | change |
|---|---|
| 1 → 2 | top-level `currency` moved into `settings.currency` |
| 2 → 3 | adds `accounts: []`. Existing transactions are unchanged and remain valid with no account (old transfers become "transfers without accounts") |

Each step refuses data that already has the field it would add. Unknown fields are carried forward so
validation reports them. On load, older data is upgraded in memory and the original text is kept in the browser
under `finregret-tracker-v2-original-v<N>`. It is written to the main key only on the next save. Data from a
newer version is never modified.

## Backups
The backup envelope is unchanged (`format: financial-regret-simulator-backup`, `formatVersion: 1`). It carries
the full version 3 data: accounts, references, currencies and all history. Backups and saved data from versions
1 and 2 are upgraded on import. A version 3 backup can't be opened by the version 2 app; it reports a newer
version and changes nothing.
