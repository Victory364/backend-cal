async function test() {
  try {
    const res = await fetch('http://localhost:5000/api/ai-solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: "What is 7% of 50?" })
    })
    const text = await res.text()
    console.log('STATUS', res.status)
    console.log(text)
    
    // second test
    const res2 = await fetch('http://localhost:5000/api/ai-solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: "A bat and a ball cost 1.10 AED in total. The bat costs 1.00 AED more than the ball. How much does the ball cost?" })
    })
    const text2 = await res2.text()
    console.log('STATUS', res2.status)
    console.log(text2)
  } catch (e) {
    console.error('ERROR', e.message)
  }
}

test()
