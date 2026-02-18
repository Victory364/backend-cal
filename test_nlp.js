const BASE_URL = 'http://localhost:5000'

const testCases = [
  'What is 7% of 50?',
  'What is 20% off 100?',
  'If 2 times a number plus 3 equals 11, what is the number?',
  'What is the average of 10, 20, and 30?',
  'A bat and a ball cost 1.10 in total. The bat costs 1.00 more than the ball. What does the ball cost?',
  'If the ratio is 3 to 5 and the first is 9, what is the second?'
]

async function test() {
  console.log('Testing NLP Word Problem Solver\n')

  for (const question of testCases) {
    try {
      const response = await fetch(`${BASE_URL}/api/ai-solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question })
      })

      const data = await response.json()
      console.log(`Question: ${question}`)
      console.log(`Answer: ${data.answer}`)
      console.log(`Method: ${data.method}`)
      if (data.explanation) console.log(`Explanation: ${data.explanation}`)
      console.log('---')
    } catch (err) {
      console.error(`Error testing "${question}":`, err.message)
    }
  }
}

test()
