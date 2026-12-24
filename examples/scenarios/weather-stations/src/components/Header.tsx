import Link from 'next/link'
import { useRouter } from 'next/router'
import { useDispatch } from 'react-redux'
import {
  accountsApi,
  useGetSessionQuery,
  useSignOutMutation,
} from '../services/accountsApi'

export function Header() {
  const router = useRouter()
  const dispatch = useDispatch()
  const { data: user, isLoading } = useGetSessionQuery()
  const [signOut] = useSignOutMutation()

  const handleSignOut = async () => {
    await signOut().unwrap()
    dispatch(accountsApi.util.resetApiState())
    await router.push('/sign-in')
  }

  return (
    <header>
      <nav>
        <Link href="/">Stations</Link> <Link href="/saved">Saved</Link>
      </nav>
      {isLoading ? (
        <p>Checking sign-in...</p>
      ) : user ? (
        <p>
          Signed in as {user.name}{' '}
          <button onClick={handleSignOut}>Sign out</button>
        </p>
      ) : (
        <p>
          Not signed in <Link href="/sign-in">Sign in</Link>
        </p>
      )}
    </header>
  )
}
