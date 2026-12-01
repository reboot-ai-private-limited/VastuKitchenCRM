import { PayslipPage } from '@/components/hr/payroll/my-payslips';

export default async function OnePayslipPage({ params }: { params: Promise<{ id: string }> }) {
  return <PayslipPage id={(await params).id} />;
}
