export const AUTHOR = 'doblesmusic';

// Logo + nombre de la app, con el autor.
export default function Brand({ small = false }) {
  return (
    <div className={`brand ${small ? 'small' : ''}`}>
      <img src="/icon.svg" alt="" />
      <div>
        <h1>FlashReply</h1>
        <a className="byline" href={`https://www.instagram.com/${AUTHOR}/`} target="_blank" rel="noreferrer">by @{AUTHOR}</a>
      </div>
    </div>
  );
}
