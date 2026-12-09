import { linkParts } from './postLinks'
export default function RichPostText({ text }: { text: string }) {
  return <p className="post-body">{linkParts(text).map((part, index) => part.href
    ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>
    : <span key={index}>{part.text}</span>)}</p>
}
