import { useRouter } from 'next/router'
import { useDispatch } from 'react-redux'
import { accountsApi, useSignInMutation } from '../services/accountsApi'

export default function SignInPage() {
  const router = useRouter()
  const dispatch = useDispatch()
  const [signIn] = useSignInMutation()

  const handleSignIn = async (user: string) => {
    await signIn(user).unwrap()
    dispatch(accountsApi.util.resetApiState())
    await router.push('/saved')
  }

  return (
    <>
      <h1>Sign in</h1>
      <button onClick={() => handleSignIn('alice')}>Alice</button>{' '}
      <button onClick={() => handleSignIn('bob')}>Bob</button>
    </>
  )
}
