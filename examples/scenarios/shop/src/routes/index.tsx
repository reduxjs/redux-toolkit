import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <ul>
      {['kettles', 'mugs', 'teas'].map((category) => (
        <li key={category}>
          <Link to="/category/$category" params={{ category }}>
            {category}
          </Link>
        </li>
      ))}
    </ul>
  )
}
