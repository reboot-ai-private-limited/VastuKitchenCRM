/**
 * The West Bengal government holiday list, for demo data and the "Load West Bengal holidays" button.
 *
 * Source: Finance (Audit) Department notifications, Government of West Bengal
 *   - 2026: No. 4188-F(P2) dated 27/11/2025 (finance.wb.gov.in/writereaddata/4188-F(P2).pdf)
 *   - 2027: No. 4418-F(P2) dated 03/12/2026 (finance.wb.gov.in/writereaddata/4418-F(P2).pdf)
 * Every date below was read from those notifications (List I public holidays and List II state
 * holidays). Not included: List III sectional holidays (Sikh, Christian, Adibasi... staff only),
 * district-only holidays (Bhanu Bhakt: Darjeeling and Kalimpong; Bir Chilarai: North Bengal), the
 * bank-only 1 April, and Karam Puja, which the notification says "to be notified later on".
 *
 * `check: true` marks dates that follow the moon and can move by a day. The notification says a
 * separate order is issued if they change, so confirm them again close to the date:
 * Shab-e-Barat, Eid-Ul-Fitr (and the day before), Id-Ud-Zoha (and the day before), Muharram,
 * Fateha-Dwaz-Daham. Everything else is fixed on the calendar or published by the state.
 *
 * Saturday entries the notification marks (**) apply to offices that work Saturdays; they are
 * listed all the same, and a Saturday that is already a weekly off simply stays an off day.
 */
export interface WbHoliday {
  date: string;
  name: string;
  /** Follows the moon: confirm against the state's order before relying on it. */
  check?: true;
}

export const WB_HOLIDAY_YEARS = [2026, 2027] as const;
export type WbHolidayYear = (typeof WB_HOLIDAY_YEARS)[number];

export const WB_HOLIDAYS: Record<WbHolidayYear, WbHoliday[]> = {
  2026: [
    { date: '2026-01-01', name: "New Year's Day" },
    { date: '2026-01-12', name: 'Birthday of Swami Vivekananda' },
    { date: '2026-01-22', name: 'Day before Saraswati Puja' },
    { date: '2026-01-23', name: "Netaji's Birthday" },
    { date: '2026-01-23', name: 'Saraswati Puja (Sree Panchami)' },
    { date: '2026-01-26', name: 'Republic Day' },
    { date: '2026-02-04', name: 'Shab-e-Barat', check: true },
    { date: '2026-02-14', name: 'Birthday of Thakur Panchanan Barma' },
    { date: '2026-03-03', name: 'Doljatra' },
    { date: '2026-03-04', name: 'Holi (day after Doljatra)' },
    { date: '2026-03-17', name: 'Birthday of Shri Shri Harichand Thakur' },
    { date: '2026-03-20', name: 'Day before Eid-Ul-Fitr', check: true },
    { date: '2026-03-21', name: 'Eid-Ul-Fitr', check: true },
    { date: '2026-03-26', name: 'Ram Navami' },
    { date: '2026-03-31', name: 'Mahavir Jayanti' },
    { date: '2026-04-03', name: 'Good Friday' },
    { date: '2026-04-14', name: 'Birthday of Dr. B. R. Ambedkar' },
    { date: '2026-04-15', name: 'Bengali New Year (Nababarsha)' },
    { date: '2026-05-01', name: 'May Day' },
    { date: '2026-05-01', name: 'Buddha Purnima' },
    { date: '2026-05-09', name: 'Birthday of Rabindranath Tagore' },
    { date: '2026-05-26', name: 'Day before Id-Ud-Zoha (Bakrid)', check: true },
    { date: '2026-05-27', name: 'Id-Ud-Zoha (Bakrid)', check: true },
    { date: '2026-06-26', name: 'Muharram', check: true },
    { date: '2026-07-16', name: 'Rathayatra' },
    { date: '2026-08-15', name: 'Independence Day' },
    { date: '2026-08-26', name: 'Fateha-Dwaz-Daham', check: true },
    { date: '2026-08-28', name: 'Rakhi Bandhan' },
    { date: '2026-09-04', name: 'Janmashtami' },
    { date: '2026-09-17', name: 'Viswakarma Puja' },
    { date: '2026-10-02', name: 'Birthday of Gandhiji' },
    { date: '2026-10-10', name: 'Mahalaya' },
    { date: '2026-10-15', name: 'Durga Puja, Maha Chaturthi' },
    { date: '2026-10-16', name: 'Durga Puja, Maha Panchami' },
    { date: '2026-10-17', name: 'Durga Puja, Maha Shashthi' },
    { date: '2026-10-19', name: 'Durga Puja, Maha Ashtami' },
    { date: '2026-10-20', name: 'Durga Puja, Maha Nabami' },
    { date: '2026-10-21', name: 'Durga Puja, Dashami' },
    { date: '2026-10-22', name: 'Additional day for Durga Puja' },
    { date: '2026-10-23', name: 'Additional day for Durga Puja' },
    { date: '2026-10-24', name: 'Additional day for Durga Puja' },
    { date: '2026-10-26', name: 'Additional day for Lakshmi Puja' },
    { date: '2026-11-09', name: 'Additional day for Kali Puja' },
    { date: '2026-11-10', name: 'Additional day for Kali Puja' },
    { date: '2026-11-11', name: 'Bhratridwitiya' },
    { date: '2026-11-12', name: 'Day after Bhratridwitiya' },
    { date: '2026-11-16', name: 'Additional day for Chhat Puja' },
    { date: '2026-11-24', name: 'Birthday of Guru Nanak' },
    { date: '2026-12-25', name: 'Christmas Day' },
  ],
  2027: [
    { date: '2027-01-01', name: "New Year's Day" },
    { date: '2027-01-12', name: 'Birthday of Swami Vivekananda' },
    { date: '2027-01-23', name: "Netaji's Birthday" },
    { date: '2027-01-26', name: 'Republic Day' },
    { date: '2027-02-11', name: 'Saraswati Puja (Sree Panchami)' },
    { date: '2027-03-06', name: 'Shivaratri' },
    { date: '2027-03-10', name: 'Eid-Ul-Fitr', check: true },
    { date: '2027-03-22', name: 'Doljatra' },
    { date: '2027-03-23', name: 'Holi (day after Doljatra)' },
    { date: '2027-03-26', name: 'Good Friday' },
    { date: '2027-04-14', name: 'Birthday of Dr. B. R. Ambedkar' },
    { date: '2027-04-15', name: 'Bengali New Year (Nababarsha)' },
    { date: '2027-04-15', name: 'Ram Navami' },
    { date: '2027-04-19', name: 'Mahavir Jayanti' },
    { date: '2027-05-01', name: 'May Day' },
    { date: '2027-05-17', name: 'Id-Ud-Zoha (Bakrid)', check: true },
    { date: '2027-05-20', name: 'Buddha Purnima' },
    { date: '2027-06-16', name: 'Muharram', check: true },
    { date: '2027-07-05', name: 'Rathayatra' },
    { date: '2027-07-06', name: 'Birthday of Dr. Syama Prasad Mookerjee' },
    { date: '2027-08-17', name: 'Rakhi Bandhan' },
    { date: '2027-08-25', name: 'Janmastami' },
    { date: '2027-09-17', name: 'Viswakarma Puja' },
    { date: '2027-09-29', name: 'Mahalaya' },
    { date: '2027-10-02', name: 'Birthday of Gandhiji' },
    { date: '2027-10-05', name: 'Durga Puja, Maha Shashthi' },
    { date: '2027-10-06', name: 'Durga Puja, Maha Saptami' },
    { date: '2027-10-07', name: 'Durga Puja, Maha Astami' },
    { date: '2027-10-08', name: 'Durga Puja, Maha Nabami' },
    // The notification lists 9 October as "Maha Nabami" a second time (most likely Dashami). The date is official.
    { date: '2027-10-09', name: 'Durga Puja (9 Oct, listed as Maha Nabami)' },
    { date: '2027-10-11', name: 'Additional day for Durga Puja' },
    { date: '2027-10-15', name: 'Lakshmi Puja' },
    { date: '2027-10-28', name: 'Kali Puja' },
    { date: '2027-10-29', name: 'Additional day for Kali Puja' },
    { date: '2027-11-04', name: 'Chhat Puja' },
    { date: '2027-11-05', name: 'Additional day for Chhat Puja' },
    { date: '2027-11-15', name: 'Birthday of Birsa Munda' },
    { date: '2027-12-25', name: 'Christmas Day' },
  ],
};

export const isWbHolidayYear = (year: number): year is WbHolidayYear =>
  (WB_HOLIDAY_YEARS as readonly number[]).includes(year);

/** The year's list as save-holiday rows, all for West Bengal. */
export function wbHolidayRows(year: WbHolidayYear): Array<{ date: string; name: string; states: string[] }> {
  return WB_HOLIDAYS[year].map((h) => ({ date: h.date, name: h.name, states: ['WB'] }));
}

/** The moon-following dates of a year, to show a "check before use" note. */
export const wbHolidaysToCheck = (year: WbHolidayYear): WbHoliday[] => WB_HOLIDAYS[year].filter((h) => h.check);
