export const AUTHOR = 'doblesmusic';

// Logo + nombre de la app, con el autor.
export default function Brand({ small = false }) {
  return (
    <div className="flex items-center gap-3">
      <img src="/icon.svg" alt="" className={small ? 'size-6' : 'size-8'} />
      <div className="grid leading-tight">
        <span className="font-semibold">FlashReply</span>
        <a className="text-xs text-muted-foreground hover:underline" href={`https://www.instagram.com/${AUTHOR}/`} target="_blank" rel="noreferrer">by @{AUTHOR}</a>
      </div>
    </div>
  );
}
