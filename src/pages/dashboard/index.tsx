import DefiQuickLinks from '@/components/dashboard/DefiQuickLinks';
import QuickActions from '@/components/dashboard/QuickActions';
import TopMoversPanel from '@/components/dashboard/TopMoversPanel';
import WalletAssetsSection from '@/modules/walletconnect/components/WalletAssetsSection';

const Dashboard = () => {
  return (
    <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-5 md:px-6 py-3 sm:py-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-5 items-start">
        {/* Main Column: Portfolio Hero + Tokens / Activity */}
        <div className="lg:col-span-8 min-w-0 flex flex-col gap-3 lg:gap-4">
          <QuickActions />

          {/* Mobile: Compact DeFi & Top Movers strips right under Hero (top access, minimal scroll) */}
          <div className="lg:hidden flex flex-col gap-2.5">
            <DefiQuickLinks variant="strip" />
            <TopMoversPanel variant="strip" />
          </div>

          <WalletAssetsSection />
        </div>

        {/* Desktop Right Rail: DeFi 2x2 + Top Movers stacked cleanly at top */}
        <div className="hidden lg:flex lg:col-span-4 min-w-0 flex-col gap-4">
          <DefiQuickLinks />
          <TopMoversPanel />
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
