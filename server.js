import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import * as math from 'mathjs'
import { GoogleGenerativeAI } from '@google/generative-ai'
import nlp from 'compromise'

dotenv.config()

const app = express()
const PORT = process.env.PORT || 5000

// Add custom functions to mathjs
const scope = {
  factorial: (n) => {
    if (n < 0) return NaN
    if (n === 0 || n === 1) return 1
    let result = 1
    for (let i = 2; i <= n; i++) result *= i
    return result
  }
}

// Middleware
app.use(cors())
app.use(express.json())

// Initialize Gemini AI
let genAI = null
if (process.env.GEMINI_API_KEY) {
  genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
}

// Health check
app.get('/', (req, res) => {
  res.json({ message: 'Calculator API is running', status: 'ok' })
})

app.get('/health', (req, res) => {
  res.json({ status: 'Calculator backend is running' })
})

// Calculate expression endpoint
app.post('/api/calculate', (req, res) => {
  try {
    const { expression } = req.body

    if (!expression) {
      return res.status(400).json({ error: 'Expression is required' })
    }

    // Use mathjs to evaluate with custom scope
    const result = math.evaluate(expression, scope)

    res.json({
      expression,
      result,
      timestamp: new Date()
    })
  } catch (error) {
    res.status(400).json({
      error: 'Invalid expression',
      message: error.message
    })
  }
})

// AI-powered natural language math solver
app.post('/api/ai-solve', async (req, res) => {
  try {
    const { question } = req.body

    if (!question) {
      return res.status(400).json({ error: 'Question is required' })
    }

    // First try heuristics for common word problems
    const heuristic = heuristicSolve(question)
    if (heuristic && heuristic.handled) {
      return res.json({
        question,
        parsed: heuristic.expression,
        result: heuristic.result,
        answer: String(heuristic.result),
        explanation: heuristic.explanation,
        method: 'heuristic'
      })
    }

    // If Gemini is available, treat this as an open-ended Q&A and use the model
    if (genAI) {
      try {
        const model = genAI.getGenerativeModel({ model: 'gemini-pro' })

        const prompt = `You are a helpful, concise assistant. Answer the user's question directly.
Question: ${question}`

        const genResult = await model.generateContent(prompt)
        const response = await genResult.response
        const text = response.text()

        return res.json({
          question,
          answer: text,
          method: 'gemini-ai'
        })
      } catch (aiErr) {
        console.error('AI Solve (gemini) error:', aiErr)
        // fall through to fallback parser
      }
    }

    // Fallback: try to parse as a math question and evaluate
    const parsed = parseNaturalLanguage(question)
    try {
      const result = math.evaluate(parsed, scope)
      return res.json({
        question,
        parsed,
        result,
        answer: String(result),
        explanation: `Calculated: ${parsed}`,
        method: 'fallback-parser'
      })
    } catch (parseError) {
      return res.status(400).json({
        error: 'Could not understand the question',
        message: `Failed to parse: "${parsed}" - ${parseError.message}`,
        originalQuestion: question,
        note: 'To enable open-ended answers for any question, set GEMINI_API_KEY in backend/.env and restart the backend.'
      })
    }

  } catch (error) {
    console.error('AI Solve error:', error)
    res.status(500).json({
      error: 'Failed to solve with AI',
      message: error.message
    })
  }
})

// Solve step-by-step
app.post('/api/solve-steps', async (req, res) => {
  try {
    const { expression } = req.body

    if (!expression) {
      return res.status(400).json({ error: 'Expression is required' })
    }

    const steps = generateSimpleSteps(expression)
    try {
      const result = math.evaluate(expression, scope)
      return res.json({
        expression,
        steps,
        result: result,
        finalResult: result,
        method: 'simple'
      })
    } catch (error) {
      return res.status(400).json({
        error: 'Cannot evaluate expression',
        message: error.message,
        expression
      })
    }

  } catch (error) {
    console.error('Solve steps error:', error)
    res.status(500).json({
      error: 'Failed to solve steps',
      message: error.message
    })
  }
})

// Function to parse natural language math
function parseNaturalLanguage(input) {
  let text = input.toLowerCase().trim()

  // Remove question marks and common question words
  text = text.replace(/^(what'?s?|what is|calculate|find|compute|solve)\s+/i, '')
  text = text.replace(/[?!.,;]$/g, '')

  // Handle "the square root of X" -> sqrt(X)
  text = text.replace(/the\s+square\s+root\s+of\s+(\d+(?:\.\d+)?)/g, 'sqrt($1)')
  text = text.replace(/\bsquare\s+root\s+of\s+(\d+(?:\.\d+)?)/g, 'sqrt($1)')
  
  // Handle "square/cube of X"
  text = text.replace(/\bsquare\s+of\s+(\d+(?:\.\d+)?)/g, '($1 ^ 2)')
  text = text.replace(/\bcube\s+of\s+(\d+(?:\.\d+)?)/g, '($1 ^ 3)')

  // Handle percentages
  text = text.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/g, '($2 * $1 / 100)')

  // Handle word operations
  text = text.replace(/\bplus\b/g, '+')
  text = text.replace(/\bminus\b/g, '-')
  text = text.replace(/\btimes\b|\bmultiplied by\b/g, '*')
  text = text.replace(/\bdivided by\b/g, '/')
  text = text.replace(/\bto the power of\b/g, '^')
  text = text.replace(/\bpower\s+of\b/g, '^')

  // Handle trigonometric
  text = text.replace(/\b(sin|cos|tan|sine|cosine|tangent)\s*\(\s*(\d+)\s*\)/g, (match, func, angle) => {
    const f = func === 'sine' ? 'sin' : func === 'cosine' ? 'cos' : func === 'tangent' ? 'tan' : func
    return `${f}(${angle})`
  })

  // Handle "sin/cos/tan of X degrees" or "sin/cos/tan X"
  text = text.replace(/\b(sin|cos|tan|sine|cosine|tangent)\s+(?:of\s+)?(\d+)\s*(?:degrees)?\b/g, (match, func, angle) => {
    const f = func === 'sine' ? 'sin' : func === 'cosine' ? 'cos' : func === 'tangent' ? 'tan' : func
    return `${f}(${angle})`
  })

  // Handle log/ln/exp
  text = text.replace(/\bnatural\s+log/g, 'ln')
  text = text.replace(/\blog\s+(?:of\s+)?(\d+)/g, 'log($1)')
  text = text.replace(/\bln\s+(?:of\s+)?(\d+)/g, 'ln($1)')
  text = text.replace(/\be\s+(?:to|to\s+the)\s+(?:power\s+of\s+)?(\d+)/g, 'exp($1)')

  // Handle "X to the power of Y"
  text = text.replace(/(\d+(?:\.\d+)?)\s+to\s+the\s+power\s+of\s+(\d+(?:\.\d+)?)/g, '($1 ^ $2)')

  // Handle factorial
  text = text.replace(/(\d+)\s*(?:factorial|!)/g, 'factorial($1)')

  return text
}

// Heuristic solver for common word problems (percentages, "X and Y cost T total, one costs D more" puzzles, etc.)
function heuristicSolve(question) {
  const q = String(question || '').toLowerCase()

  // Percentage: "7% of 50" -> compute directly
  const pct = q.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i)
  if (pct) {
    const p = parseFloat(pct[1])
    const val = parseFloat(pct[2])
    const result = (val * p) / 100
    console.log('heuristic: percentage', p, 'of', val, '->', result)
    return {
      handled: true,
      result,
      expression: `(${val} * ${p} / 100)`,
      explanation: `${p}% of ${val} = ${result}`
    }
  }

  // Discount/reduction: "X% off Y" or "X% discount on Y"
  const discount = q.match(/(\d+(?:\.\d+)?)\s*%\s*(?:off|discount|reduction)\s+(?:on\s+)?(\d+(?:\.\d+)?)/i)
  if (discount) {
    const discPercent = parseFloat(discount[1])
    const original = parseFloat(discount[2])
    const discountAmount = (original * discPercent) / 100
    const finalPrice = original - discountAmount
    return {
      handled: true,
      result: finalPrice,
      expression: `${original} * (1 - ${discPercent} / 100)`,
      explanation: `${discPercent}% off ${original} = ${original} - ${discountAmount} = ${finalPrice}`
    }
  }

  // Simple addition: "X and Y together" or "X plus Y"
  const simpleAdd = q.match(/(\d+(?:\.\d+)?)\s+(?:and|plus)\s+(\d+(?:\.\d+)?)/i)
  if (simpleAdd && !q.includes('more than') && !q.includes('%')) {
    const num1 = parseFloat(simpleAdd[1])
    const num2 = parseFloat(simpleAdd[2])
    const result = num1 + num2
    return {
      handled: true,
      result,
      expression: `${num1} + ${num2}`,
      explanation: `${num1} plus ${num2} = ${result}`
    }
  }

  // Common "two items total and one costs D more than the other" pattern.
  // Example: "A bat and a ball cost 1.10 AED in total. The bat costs 1.00 AED more than the ball."
  if (q.includes('more than') && (q.includes('total') || q.includes('in total') || q.includes('cost'))) {
    const nums = (q.match(/\d+(?:\.\d+)?/g) || []).map(n => parseFloat(n))
    if (nums.length >= 2) {
      const total = nums[0]
      const diff = nums[nums.length - 1]
      const x = (total - diff) / 2
      if (!Number.isNaN(x)) {
        console.log('heuristic: two-item cost puzzle', { total, diff, x })
        return {
          handled: true,
          result: x,
          expression: `(total - diff) / 2 = (${total} - ${diff}) / 2`,
          explanation: `Let item 1 = x, item 2 = x + ${diff}. Then 2x + ${diff} = ${total}, so x = (${total} - ${diff})/2 = ${x}`
        }
      }
    }
  }

  // Average: "average of X and Y" or "mean of X, Y, Z"
  const avgMatch = q.match(/(?:average|mean)\s+of\s+([\d.,\s+and]+)/i)
  if (avgMatch) {
    const nums = (avgMatch[1].match(/\d+(?:\.\d+)?/g) || []).map(n => parseFloat(n))
    if (nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0)
      const avg = sum / nums.length
      return {
        handled: true,
        result: avg,
        expression: `(${nums.join(' + ')}) / ${nums.length}`,
        explanation: `Average of ${nums.join(', ')} = ${sum} / ${nums.length} = ${avg}`
      }
    }
  }

  // Ratio: "X to Y" or "X:Y ratio" simple scaling
  const ratioMatch = q.match(/(?:if\s+)?(?:the\s+)?ratio\s+(?:is\s+)?(\d+(?:\.\d+)?)\s*(?:to|:)\s*(\d+(?:\.\d+)?)\s+(?:and|with|if)\s+(?:the\s+)?first\s+(?:is|=)\s*(\d+(?:\.\d+)?)/i) || q.match(/ratio\s*[:\s]+(\d+)\s*[:\s]+(\d+).*?first\s*[=:]\s*(\d+)/i)
  if (ratioMatch) {
    const ratio1 = parseFloat(ratioMatch[1])
    const ratio2 = parseFloat(ratioMatch[2])
    const value1 = parseFloat(ratioMatch[3])
    const value2 = (value1 * ratio2) / ratio1
    return {
      handled: true,
      result: value2,
      expression: `(${value1} * ${ratio2}) / ${ratio1}`,
      explanation: `In ratio ${ratio1}:${ratio2}, if first = ${value1}, then second = ${value2}`
    }
  }

  // Linear equation: "k times a number plus m equals n"
  const linearMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:times|x)\s+(?:a\s+)?(?:number|x)\s*(?:plus|\+)\s*(\d+(?:\.\d+)?)\s*(?:equals?|=)\s*(\d+(?:\.\d+)?)/i)
  if (linearMatch) {
    const k = parseFloat(linearMatch[1])
    const m = parseFloat(linearMatch[2])
    const n = parseFloat(linearMatch[3])
    const x = (n - m) / k
    return {
      handled: true,
      result: x,
      expression: `(${n} - ${m}) / ${k}`,
      explanation: `Solve ${k}x + ${m} = ${n} => x = (${n} - ${m}) / ${k} = ${x}`
    }
  }

  // If not handled, return false
  return { handled: false }
}

// NLP-enhanced solver: use compromise to extract quantities and relationships
function nlpWordProblemSolver(question) {
  try {
    const doc = nlp(String(question))
    // extract numbers with units (if any)
    const numbers = doc.numbers().values().toArray().map(n => ({
      text: n.number,
      normal: n.normal
    }))

    // basic patterns: "X% of Y", "A and B cost T total" handled elsewhere
    // Try to detect simple linear equations phrased in everyday language
    // Example: "If 3 times a number plus 2 equals 11, what is the number?"
    const text = doc.text().toLowerCase()

    // Pattern: "k times a number" or "k times x" etc.
    const eqMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:times|x)\s*(?:a\s+)?(?:number|x|it)\s*(?:plus|\+)\s*(\d+(?:\.\d+)?)\s*(?:equals|=)\s*(\d+(?:\.\d+)?)/)
    if (eqMatch) {
      const k = parseFloat(eqMatch[1])
      const plus = parseFloat(eqMatch[2])
      const total = parseFloat(eqMatch[3])
      // k * x + plus = total => x = (total - plus)/k
      const x = (total - plus) / k
      return {
        handled: true,
        result: x,
        expression: `(${total} - ${plus}) / ${k}`,
        explanation: `Solved linear equation: ${k}*x + ${plus} = ${total} => x = ${x}`
      }
    }

    return { handled: false }
  } catch (e) {
    console.error('NLP solver error:', e)
    return { handled: false }
  }
}

// Generate simple step-by-step breakdown
function generateSimpleSteps(expression) {
  const steps = []

  steps.push({
    step: 1,
    operation: 'Original Expression',
    calculation: expression,
    result: null
  })

  try {
    const result = math.evaluate(expression, scope)
    steps.push({
      step: 2,
      operation: 'Final Result',
      calculation: `Evaluating: ${expression}`,
      result: result
    })
  } catch (e) {
    steps.push({
      step: 2,
      operation: 'Error',
      calculation: e.message,
      result: null
    })
  }

  return steps
}

app.listen(PORT, () => {
 console.log(`Calculator backend running on port ${PORT}`)
  console.log(`AI Integration: ${genAI ? 'Enabled (Gemini)' : 'Disabled (using fallback parser)'}`)
})
