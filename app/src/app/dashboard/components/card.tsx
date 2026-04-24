interface CardProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  className?: string;
}

export default function Card({ children, header, className = "" }: CardProps) {
  return (
    <div className={`glass rounded-xl p-5 ${className}`}>
      {header && (
        <div className="mb-4 pb-3 border-b border-border">{header}</div>
      )}
      {children}
    </div>
  );
}
