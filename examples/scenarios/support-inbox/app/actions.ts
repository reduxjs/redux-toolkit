'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

export async function signIn(form: FormData) {
  ;(await cookies()).set('agent', form.get('agent') === 'bob' ? 'bob' : 'alice')
  redirect('/')
}

export async function signOut() {
  ;(await cookies()).delete('agent')
  redirect('/')
}
