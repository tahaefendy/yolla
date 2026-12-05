import { useId, type ReactNode } from 'react';

interface Props {
  /** Başlık üstündeki küçük etiket: [vurgulu kısım, açıklama]. */
  eyebrow?: [string, string?];
  title: ReactNode;
  description?: ReactNode;
  /** Sağdaki alan: özet rakam, düğmeler veya kısa bilgi kartı. */
  aside?: ReactNode;
  /** Başlığın altında tam genişlikte duran ek içerik (ilerleme, sekmeler). */
  children?: ReactNode;
  /** Dar (720 px) sütunlu sayfalarla hizalı olsun. */
  narrow?: boolean;
}

/** İç sayfaların ortak açılış bandı: ana sayfadaki ızgara zemin ve başlık diliyle aynı. */
export default function PageHero({ eyebrow, title, description, aside, children, narrow }: Props) {
  const id = useId();
  return (
    <section className={narrow ? 'page-hero narrow-hero' : 'page-hero'} aria-labelledby={id}>
      <div className="page-hero-bg" aria-hidden="true" />
      <div className="page-hero-row">
        <div className="page-hero-copy">
          {eyebrow && (
            <span className="eyebrow-pill">
              <b>{eyebrow[0]}</b>
              {eyebrow[1] && ` ${eyebrow[1]}`}
            </span>
          )}
          <h1 id={id}>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {aside && <div className="page-hero-aside">{aside}</div>}
      </div>
      {children && <div className="page-hero-extra">{children}</div>}
    </section>
  );
}
