import { ArrowUpRight, Atom, Calculator, CodeXml, Palette } from 'lucide-react'

const topics = [
  { name: 'Coding', Icon: CodeXml, color: '#a78bfa', query: 'programming tutorials' },
  { name: 'Science', Icon: Atom, color: '#b9f56b', query: 'science explained' },
  { name: 'Math', Icon: Calculator, color: '#ff9dbb', query: 'math lessons' },
  { name: 'Design', Icon: Palette, color: '#f9e547', query: 'design fundamentals' },
]

export function Topics() {
  return (
    <section aria-labelledby="topics" className="topics">
      <h2 id="topics" className="flex items-center gap-3">Explore topics</h2>
      <div className="grid grid-cols-2 gap-3 mt-4">
        {topics.map(({ name, Icon, color, query }) => (
          <a key={name} href={'https://www.youtube.com/results?search_query=' + encodeURIComponent(query)}
            className="topic" target="_blank" rel="noreferrer" title={'Search YouTube for ' + query}>
            <Icon color={color} size={21} aria-hidden="true" />
            {name}
            <ArrowUpRight className="ml-auto text-neutral-400" size={16} aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  )
}
