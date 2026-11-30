/** The only thing another module may import from `operations/`. */
export interface OperationsPublicContract {
  /**
   * For the reminders run: alerts every stage past its forecast and not done. Safe to repeat: once
   * per stage per day. Returns how many alerts went out.
   */
  alertOverdue(): Promise<number>;
}
