import type { PointTransactionHistoryItem } from '@gamification/shared';
import { formatSignedPoints, formatTransactionDate, newestFirst } from '../points';
import './PointsHistoryList.css';

/** Manual awards show their comment; activity awards show the activity or badge name. */
function transactionComment(transaction: PointTransactionHistoryItem): string | null {
  if (transaction.source !== 'activity') return transaction.comment;
  const name = transaction.badgeName
    ? 'Odznaka: ' + transaction.badgeName
    : transaction.activityName || null;
  if (name && transaction.comment && transaction.comment !== name) {
    return name + '\n' + transaction.comment;
  }
  return name || transaction.comment;
}

/**
 * Point transactions of one student in one group, newest first, with the same date,
 * signed amount, author and comment format as the lecturer's history dialog (SCRUM-127).
 * Two columns: signed amount (and "Komentarz:" under it) on the left, date and author
 * (and the comment text) on the right. Entries without a comment have a single row.
 * Shows "Brak przyznanych punktów." when there are no transactions.
 */
export function PointsHistoryList({
  transactions,
  label,
}: {
  transactions: readonly PointTransactionHistoryItem[];
  /** Accessible name of the list, e.g. "Historia punktów studenta s512345". */
  label: string;
}) {
  const ordered = newestFirst(transactions);

  if (ordered.length === 0) {
    return <p className="points-history__empty">Brak przyznanych punktów.</p>;
  }

  return (
    <ol className="points-history__list" aria-label={label}>
      {ordered.map((transaction) => {
        const comment = transactionComment(transaction);
        // Badges carry no points; keep an empty cell so the date stays in the right column.
        const isBadge = transaction.source === 'activity' && Boolean(transaction.badgeName);
        return (
          <li key={transaction.id} className="points-history__item">
            {isBadge ? (
              <span aria-hidden="true" />
            ) : (
              <span
                className={[
                  'points-history__amount',
                  transaction.amount < 0 && 'points-history__amount--negative',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {formatSignedPoints(transaction.amount)}
              </span>
            )}
            <p className="points-history__meta">
              <time dateTime={transaction.createdAt}>
                {formatTransactionDate(transaction.createdAt)}
              </time>
              {' · '}
              {transaction.awardedByLogin
                ? `Przyznał(a): ${transaction.awardedByLogin}`
                : 'Konto prowadzącego usunięte'}
            </p>
            {comment && (
              <>
                <span className="points-history__comment-label">Komentarz:</span>
                <p className="points-history__comment">{comment}</p>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
