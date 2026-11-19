import Header from '@/components/Header';
import { cn } from '@/lib/utils';

interface IProps {
  containerClassName?: string;
  pageClassName?: string;
}

const Page: React.FC<React.PropsWithChildren<IProps>> = ({ containerClassName, children, pageClassName }) => {
  return (
    <div className={cn('flex min-h-screen flex-col bg-background text-foreground', pageClassName)}>
      <Header />
      <main className={cn('mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pt-4 pb-12', containerClassName)}>
        {children}
      </main>
    </div>
  );
};

export default Page;
