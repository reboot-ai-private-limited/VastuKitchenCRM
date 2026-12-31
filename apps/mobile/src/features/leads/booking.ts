export type Booking = {
  siteAddress: string;
  requirements: string;
  commitments: string;
  deliveryDate: string;
};

export function bookingFields(booking: Booking) {
  const siteAddress = booking.siteAddress.trim();
  const requirements = booking.requirements.trim();
  const commitments = booking.commitments.trim();
  const deliveryDate = booking.deliveryDate;
  return {
    ...(siteAddress && { siteAddress }),
    ...(requirements || commitments || deliveryDate
      ? {
          salesBrief: {
            ...(requirements && { requirements }),
            ...(commitments && { commitments }),
            ...(deliveryDate && { deliveryDate }),
          },
        }
      : {}),
  };
}
