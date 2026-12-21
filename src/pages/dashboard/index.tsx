import DefiQuickLinks from '@/components/dashboard/DefiQuickLinks';
import QuickActions from '@/components/dashboard/QuickActions';
import WalletAssetsSection from '@/modules/walletconnect/components/WalletAssetsSection';

const Dashboard = () => {
  return (
    <div className="w-full px-3 sm:px-4 md:px-6 py-2 sm:py-4 lg:bg-bg-secondary/40 lg:backdrop-blur-xl lg:rounded-2xl lg:shadow-premium transition-all space-y-3 sm:space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
        <div className="lg:col-span-7 min-w-0">
          <QuickActions />
        </div>
        <div className="lg:col-span-5 min-w-0">
          <DefiQuickLinks />
        </div>
      </div>
      <WalletAssetsSection />
    </div>
  );
};

export default Dashboard;
