// Matching mobile numbers and emails are typed in by administrators and prove nothing.
// Call this only after the same person has authenticated as every account in the list.
export async function linkAccounts(db, userIds) {
  await db.query(
    `WITH existing AS (
       SELECT DISTINCT account_link_id AS id FROM users
       WHERE id = ANY($1::uuid[]) AND account_link_id IS NOT NULL
     ), link AS MATERIALIZED (
       SELECT COALESCE((SELECT id FROM existing ORDER BY id LIMIT 1), gen_random_uuid()) AS id
     )
     UPDATE users SET account_link_id = link.id
     FROM link
     WHERE users.id = ANY($1::uuid[]) OR users.account_link_id IN (SELECT id FROM existing)`,
    [userIds]
  );
}
