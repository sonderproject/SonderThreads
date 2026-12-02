/** True when an AI provider refused a request because of billing or a bad key (plain module; tested in scripts/credit-alert.test.mts). */
export function isBillingProblem(status: number, body: string): boolean {
  return (
    status === 401 ||
    status === 402 ||
    (status === 429 && /insufficient_quota|credit_balance|billing|quota/i.test(body)) ||
    (status === 400 && /credit balance|billing/i.test(body))
  );
}
