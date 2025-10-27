"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Play, RotateCcw, Zap } from "lucide-react"

type GameState = "intro" | "playing" | "paused"

interface Event {
  time: number
  type: "pulse" | "flash" | "wave"
  triggered: boolean
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  hue: number
}

interface Vector4D {
  x: number
  y: number
  z: number
  w: number
}

interface Vector3D {
  x: number
  y: number
  z: number
}

// Project 4D point to 3D
function project4Dto3D(point: Vector4D, distance = 2): Vector3D {
  const w = 1 / (distance - point.w)
  return {
    x: point.x * w,
    y: point.y * w,
    z: point.z * w,
  }
}

// Project 3D point to 2D
function project3Dto2D(point: Vector3D, distance = 3): { x: number; y: number } {
  const scale = distance / (distance + point.z)
  return {
    x: point.x * scale,
    y: point.y * scale,
  }
}

// Rotate in 4D space (XW plane)
function rotateXW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x * cos - point.w * sin,
    y: point.y,
    z: point.z,
    w: point.x * sin + point.w * cos,
  }
}

// Rotate in 4D space (YW plane)
function rotateYW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x,
    y: point.y * cos - point.w * sin,
    z: point.z,
    w: point.y * sin + point.w * cos,
  }
}

// Rotate in 4D space (ZW plane)
function rotateZW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x,
    y: point.y,
    z: point.z * cos - point.w * sin,
    w: point.z * sin + point.w * cos,
  }
}

// Generate tesseract (hypercube) vertices
function generateTesseract(): Vector4D[] {
  const vertices: Vector4D[] = []
  for (let i = 0; i < 16; i++) {
    vertices.push({
      x: i & 1 ? 1 : -1,
      y: i & 2 ? 1 : -1,
      z: i & 4 ? 1 : -1,
      w: i & 8 ? 1 : -1,
    })
  }
  return vertices
}

// Tesseract edges (connecting vertices)
const tesseractEdges = [
  [0, 1],
  [1, 3],
  [3, 2],
  [2, 0], // Front face
  [4, 5],
  [5, 7],
  [7, 6],
  [6, 4], // Back face
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7], // Connecting edges
  [8, 9],
  [9, 11],
  [11, 10],
  [10, 8], // Inner front
  [12, 13],
  [13, 15],
  [15, 14],
  [14, 12], // Inner back
  [8, 12],
  [9, 13],
  [10, 14],
  [11, 15], // Inner connecting
  [0, 8],
  [1, 9],
  [2, 10],
  [3, 11], // Outer to inner front
  [4, 12],
  [5, 13],
  [6, 14],
  [7, 15], // Outer to inner back
]

export default function PAAGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const [gameState, setGameState] = useState<GameState>("intro")
  const [score, setScore] = useState(0)
  const [anticipationAccuracy, setAnticipationAccuracy] = useState(0)
  const [predictiveField, setPredictiveField] = useState(0)
  const [level, setLevel] = useState(1)

  const gameStateRef = useRef<{
    events: Event[]
    lastEventTime: number
    startTime: number
    anticipations: number[]
    particles: Particle[]
    fieldPulse: number
    wavePhase: number
    rotation4D: { xw: number; yw: number; zw: number; xy: number; xz: number; yz: number }
    morphPhase: number
  }>({
    events: [],
    lastEventTime: 0,
    startTime: 0,
    anticipations: [],
    particles: [],
    fieldPulse: 0,
    wavePhase: 0,
    rotation4D: { xw: 0, yw: 0, zw: 0, xy: 0, xz: 0, yz: 0 },
    morphPhase: 0,
  })

  // Initialize audio context
  const initAudio = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)()
    }
    return audioContextRef.current
  }, [])

  // Play anticipatory sound
  const playSound = useCallback((frequency: number, duration: number, volume = 0.3) => {
    const ctx = audioContextRef.current
    if (!ctx) return

    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)

    oscillator.frequency.value = frequency
    oscillator.type = "sine"

    gainNode.gain.setValueAtTime(volume, ctx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + duration)
  }, [])

  // Generate next event
  const generateEvent = useCallback(
    (currentTime: number): Event => {
      const types: Event["type"][] = ["pulse", "flash", "wave"]
      const baseInterval = Math.max(1500 - level * 100, 800)
      const variance = 300

      return {
        time: currentTime + baseInterval + Math.random() * variance,
        type: types[Math.floor(Math.random() * types.length)],
        triggered: false,
      }
    },
    [level],
  )

  // Handle player anticipation
  const handleAnticipation = useCallback(() => {
    if (gameState !== "playing") return

    const currentTime = Date.now() - gameStateRef.current.startTime
    const state = gameStateRef.current

    // Find the next upcoming event
    const nextEvent = state.events.find((e) => !e.triggered && e.time > currentTime)

    if (nextEvent) {
      const timeDiff = nextEvent.time - currentTime
      const anticipationWindow = 500 // ms before event

      if (timeDiff <= anticipationWindow && timeDiff > 0) {
        // Good anticipation!
        const accuracy = 1 - timeDiff / anticipationWindow
        state.anticipations.push(accuracy)

        // Update score and field
        const points = Math.floor(accuracy * 100)
        setScore((prev) => prev + points)
        setPredictiveField((prev) => Math.min(prev + accuracy * 10, 100))

        // Play harmonious sound
        playSound(440 + accuracy * 220, 0.3, 0.2)

        // Create particles
        const canvas = canvasRef.current
        if (canvas) {
          for (let i = 0; i < 10; i++) {
            state.particles.push({
              x: canvas.width / 2,
              y: canvas.height / 2,
              vx: (Math.random() - 0.5) * 5,
              vy: (Math.random() - 0.5) * 5,
              life: 1,
              maxLife: 1,
              size: 2 + Math.random() * 3,
              hue: 180 + accuracy * 100,
            })
          }
        }

        // Calculate average accuracy
        const avgAccuracy = state.anticipations.reduce((a, b) => a + b, 0) / state.anticipations.length
        setAnticipationAccuracy(avgAccuracy * 100)

        // Level up
        if (state.anticipations.length % 10 === 0) {
          setLevel((prev) => prev + 1)
        }
      } else if (timeDiff > anticipationWindow) {
        // Too early - create feedback echo
        playSound(200, 0.2, 0.1)
        setPredictiveField((prev) => Math.max(prev - 5, 0))
      }
    }
  }, [gameState, playSound])

  // Game loop
  useEffect(() => {
    if (gameState !== "playing") return

    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // Set canvas size
    const resizeCanvas = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }
    resizeCanvas()
    window.addEventListener("resize", resizeCanvas)

    const state = gameStateRef.current
    state.startTime = Date.now()
    state.events = [generateEvent(0)]
    state.anticipations = []
    state.particles = []

    let animationId: number

    const animate = () => {
      const currentTime = Date.now() - state.startTime

      ctx.fillStyle = "rgba(15, 15, 25, 0.2)"
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      state.rotation4D.xw += 0.008
      state.rotation4D.yw += 0.012
      state.rotation4D.zw += 0.006
      state.rotation4D.xy += 0.004
      state.rotation4D.xz += 0.007
      state.rotation4D.yz += 0.005
      state.morphPhase += 0.01

      // Draw rotating tesseract (hypercube)
      const tesseractVertices = generateTesseract()
      const projectedVertices: { x: number; y: number }[] = []

      tesseractVertices.forEach((vertex) => {
        // Apply 4D rotations
        let rotated = rotateXW(vertex, state.rotation4D.xw)
        rotated = rotateYW(rotated, state.rotation4D.yw)
        rotated = rotateZW(rotated, state.rotation4D.zw)

        // Scale the hypercube
        const scale = 0.4 + Math.sin(state.morphPhase) * 0.1
        rotated = {
          x: rotated.x * scale,
          y: rotated.y * scale,
          z: rotated.z * scale,
          w: rotated.w * scale,
        }

        // Project to 3D then 2D
        const point3D = project4Dto3D(rotated, 2)
        const point2D = project3Dto2D(point3D, 4)

        // Center on screen
        projectedVertices.push({
          x: canvas.width / 2 + point2D.x * 120,
          y: canvas.height / 2 + point2D.y * 120,
        })
      })

      // Draw tesseract edges with depth-based opacity
      tesseractEdges.forEach(([i, j]) => {
        const v1 = tesseractVertices[i]
        const v2 = tesseractVertices[j]

        // Calculate depth (w coordinate) for opacity
        const depth = (v1.w + v2.w) / 2
        const opacity = 0.15 + (depth + 1) * 0.15

        ctx.strokeStyle = `rgba(100, 200, 255, ${opacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 8
        ctx.shadowColor = `rgba(100, 200, 255, ${opacity * 0.5})`
        ctx.beginPath()
        ctx.moveTo(projectedVertices[i].x, projectedVertices[i].y)
        ctx.lineTo(projectedVertices[j].x, projectedVertices[j].y)
        ctx.stroke()
      })
      ctx.shadowBlur = 0

      const simplexVertices: Vector4D[] = [
        { x: 1, y: 1, z: 1, w: -1 / Math.sqrt(5) },
        { x: 1, y: -1, z: -1, w: -1 / Math.sqrt(5) },
        { x: -1, y: 1, z: -1, w: -1 / Math.sqrt(5) },
        { x: -1, y: -1, z: 1, w: -1 / Math.sqrt(5) },
        { x: 0, y: 0, z: 0, w: Math.sqrt(5) - 1 / Math.sqrt(5) },
      ]

      const projectedSimplex: { x: number; y: number }[] = []
      simplexVertices.forEach((vertex) => {
        let rotated = rotateXW(vertex, state.rotation4D.xw * 1.5)
        rotated = rotateYW(rotated, state.rotation4D.yw * 1.3)
        rotated = rotateZW(rotated, state.rotation4D.zw * 1.7)

        const scale = 0.5 + Math.cos(state.morphPhase * 1.3) * 0.15
        rotated = {
          x: rotated.x * scale,
          y: rotated.y * scale,
          z: rotated.z * scale,
          w: rotated.w * scale,
        }

        const point3D = project4Dto3D(rotated, 2.5)
        const point2D = project3Dto2D(point3D, 4)

        projectedSimplex.push({
          x: canvas.width / 2 + point2D.x * 150,
          y: canvas.height / 2 + point2D.y * 150,
        })
      })

      // Draw simplex edges
      const simplexEdges = [
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [1, 2],
        [1, 3],
        [1, 4],
        [2, 3],
        [2, 4],
        [3, 4],
      ]
      simplexEdges.forEach(([i, j]) => {
        ctx.strokeStyle = `rgba(150, 100, 255, 0.12)`
        ctx.lineWidth = 1
        ctx.shadowBlur = 6
        ctx.shadowColor = `rgba(150, 100, 255, 0.08)`
        ctx.beginPath()
        ctx.moveTo(projectedSimplex[i].x, projectedSimplex[i].y)
        ctx.lineTo(projectedSimplex[j].x, projectedSimplex[j].y)
        ctx.stroke()
      })
      ctx.shadowBlur = 0

      for (let layer = 0; layer < 5; layer++) {
        const layerPhase = state.morphPhase + layer * 0.4
        const opacity = 0.06 + Math.sin(layerPhase) * 0.03
        const hue = 180 + layer * 15 + Math.sin(state.morphPhase) * 20

        ctx.strokeStyle = `hsla(${hue}, 100%, 60%, ${opacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 10
        ctx.shadowColor = `hsla(${hue}, 100%, 60%, ${opacity * 2})`

        ctx.beginPath()
        for (let x = 0; x < canvas.width; x += 12) {
          // Multi-dimensional wave equation
          const y =
            canvas.height / 2 +
            Math.sin(x * 0.006 + layerPhase) * (35 + layer * 12) +
            Math.cos(x * 0.009 + layerPhase * 0.7) * (18 + layer * 6) +
            Math.sin(x * 0.015 + layerPhase * 1.3) * (10 + layer * 3)

          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0

      // Update wave phase
      state.wavePhase += 0.02

      for (let i = 0; i < 7; i++) {
        const opacity = 0.08 + Math.sin(state.wavePhase + i * 0.5) * 0.04
        const hue = 195 + i * 10
        ctx.strokeStyle = `hsla(${hue}, 100%, 60%, ${opacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 10
        ctx.shadowColor = `hsla(${hue}, 100%, 60%, ${opacity * 2})`

        ctx.beginPath()
        for (let x = 0; x < canvas.width; x += 15) {
          const y =
            canvas.height / 2 +
            Math.sin(x * 0.008 + state.wavePhase + i * 0.3) * (40 + i * 15) +
            Math.cos(x * 0.012 + state.wavePhase * 0.7 + i * 0.5) * (20 + i * 8)
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0

      const fieldRadius = 60 + predictiveField * 2.5

      // Outer glow
      const outerGlow = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius * 0.5,
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius * 1.5,
      )
      outerGlow.addColorStop(0, `rgba(100, 200, 255, ${0.15 + state.fieldPulse * 0.15})`)
      outerGlow.addColorStop(0.5, `rgba(150, 100, 255, ${0.08 + state.fieldPulse * 0.08})`)
      outerGlow.addColorStop(1, "rgba(0, 200, 255, 0)")

      ctx.fillStyle = outerGlow
      ctx.beginPath()
      ctx.arc(canvas.width / 2, canvas.height / 2, fieldRadius * 1.5, 0, Math.PI * 2)
      ctx.fill()

      // Inner core
      const gradient = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        0,
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius,
      )
      gradient.addColorStop(0, `rgba(0, 220, 255, ${0.4 + state.fieldPulse * 0.3})`)
      gradient.addColorStop(0.4, `rgba(100, 180, 255, ${0.25 + state.fieldPulse * 0.2})`)
      gradient.addColorStop(0.7, `rgba(150, 120, 255, ${0.12 + state.fieldPulse * 0.1})`)
      gradient.addColorStop(1, "rgba(0, 200, 255, 0)")

      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(canvas.width / 2, canvas.height / 2, fieldRadius, 0, Math.PI * 2)
      ctx.fill()

      ctx.save()
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(state.wavePhase * 0.5)
      ctx.strokeStyle = `rgba(0, 220, 255, ${0.3 + state.fieldPulse * 0.2})`
      ctx.lineWidth = 2
      ctx.setLineDash([10, 10])
      ctx.beginPath()
      ctx.arc(0, 0, fieldRadius * 0.8, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()

      state.particles = state.particles.filter((p) => {
        p.x += p.vx
        p.y += p.vy
        p.vx *= 0.98
        p.vy *= 0.98
        p.life -= 0.015

        if (p.life > 0) {
          // Particle glow
          ctx.shadowBlur = 15
          ctx.shadowColor = `hsla(${p.hue}, 100%, 60%, ${p.life * 0.8})`
          ctx.fillStyle = `hsla(${p.hue}, 100%, 70%, ${p.life})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2)
          ctx.fill()

          // Particle core
          ctx.fillStyle = `hsla(${p.hue}, 100%, 90%, ${p.life * 0.8})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size * p.life * 0.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
          return true
        }
        return false
      })

      // Process events
      state.events.forEach((event, index) => {
        const timeUntilEvent = event.time - currentTime

        if (!event.triggered) {
          if (timeUntilEvent < 1200 && timeUntilEvent > 0) {
            const progress = 1 - timeUntilEvent / 1200
            const baseRadius = 35

            // Multiple expanding rings
            for (let i = 0; i < 3; i++) {
              const ringProgress = (progress + i * 0.15) % 1
              const opacity = (1 - ringProgress) * 0.6
              const hintRadius = baseRadius + ringProgress * 60

              ctx.strokeStyle = `rgba(0, 255, 220, ${opacity})`
              ctx.lineWidth = 3
              ctx.shadowBlur = 15
              ctx.shadowColor = `rgba(0, 255, 220, ${opacity * 0.5})`
              ctx.beginPath()
              ctx.arc(canvas.width / 2, canvas.height / 2, hintRadius, 0, Math.PI * 2)
              ctx.stroke()
            }
            ctx.shadowBlur = 0

            if (timeUntilEvent < 600) {
              const shapeProgress = 1 - timeUntilEvent / 600
              const shapeOpacity = shapeProgress * 0.4
              const shapeSize = 15 + shapeProgress * 10

              ctx.save()
              ctx.translate(canvas.width / 2, canvas.height / 2)
              ctx.rotate(state.wavePhase * 2)

              for (let i = 0; i < 6; i++) {
                const angle = (Math.PI * 2 * i) / 6
                const x = Math.cos(angle) * (baseRadius + 40)
                const y = Math.sin(angle) * (baseRadius + 40)

                ctx.fillStyle = `rgba(150, 100, 255, ${shapeOpacity})`
                ctx.fillRect(x - shapeSize / 2, y - shapeSize / 2, shapeSize, shapeSize)
              }
              ctx.restore()
            }
          }

          // Trigger event
          if (timeUntilEvent <= 0) {
            event.triggered = true
            state.fieldPulse = 1

            // Play event sound
            playSound(880, 0.15, 0.25)

            switch (event.type) {
              case "pulse":
                // Radial burst with more particles
                for (let i = 0; i < 30; i++) {
                  const angle = (Math.PI * 2 * i) / 30
                  const speed = 3 + Math.random() * 2
                  state.particles.push({
                    x: canvas.width / 2,
                    y: canvas.height / 2,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    maxLife: 1,
                    size: 3 + Math.random() * 2,
                    hue: 180 + Math.random() * 40,
                  })
                }
                break
              case "flash":
                // Screen flash with gradient
                const flashGradient = ctx.createRadialGradient(
                  canvas.width / 2,
                  canvas.height / 2,
                  0,
                  canvas.width / 2,
                  canvas.height / 2,
                  Math.max(canvas.width, canvas.height) / 2,
                )
                flashGradient.addColorStop(0, "rgba(0, 255, 220, 0.3)")
                flashGradient.addColorStop(0.5, "rgba(100, 150, 255, 0.15)")
                flashGradient.addColorStop(1, "rgba(0, 255, 220, 0)")
                ctx.fillStyle = flashGradient
                ctx.fillRect(0, 0, canvas.width, canvas.height)
                break
              case "wave":
                // Spiral particles
                for (let i = 0; i < 20; i++) {
                  const angle = (Math.PI * 2 * i) / 20 + state.wavePhase
                  const radius = 50 + i * 5
                  state.particles.push({
                    x: canvas.width / 2 + Math.cos(angle) * radius,
                    y: canvas.height / 2 + Math.sin(angle) * radius,
                    vx: Math.cos(angle + Math.PI / 2) * 2,
                    vy: Math.sin(angle + Math.PI / 2) * 2,
                    life: 1,
                    maxLife: 1,
                    size: 2.5,
                    hue: 200 + i * 5,
                  })
                }
                break
            }

            // Generate next event
            state.events.push(generateEvent(currentTime))
          }
        }
      })

      // Decay field pulse
      state.fieldPulse *= 0.92

      // Remove old events
      state.events = state.events.filter((e) => !e.triggered || e.time > currentTime - 1000)

      animationId = requestAnimationFrame(animate)
    }

    animate()

    return () => {
      cancelAnimationFrame(animationId)
      window.removeEventListener("resize", resizeCanvas)
    }
  }, [gameState, predictiveField, generateEvent, playSound])

  // Keyboard handler
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.code === "Space" && gameState === "playing") {
        e.preventDefault()
        handleAnticipation()
      }
    }

    window.addEventListener("keydown", handleKeyPress)
    return () => window.removeEventListener("keydown", handleKeyPress)
  }, [gameState, handleAnticipation])

  const startGame = () => {
    initAudio()
    setGameState("playing")
    setScore(0)
    setAnticipationAccuracy(0)
    setPredictiveField(0)
    setLevel(1)
  }

  const resetGame = () => {
    setGameState("intro")
    setScore(0)
    setAnticipationAccuracy(0)
    setPredictiveField(0)
    setLevel(1)
  }

  return (
    <div className="relative w-full h-screen overflow-hidden bg-background">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" onClick={handleAnticipation} />

      <div className="absolute top-0 left-0 right-0 p-8 pointer-events-none">
        <div className="max-w-7xl mx-auto flex items-start justify-between">
          <div className="space-y-3">
            <div className="font-mono text-xs text-primary/50 tracking-[0.2em] uppercase">
              Predictive Anticipatory Activity
            </div>
            <div
              className="text-6xl font-bold text-primary tracking-tight glow-text"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {score.toLocaleString()}
            </div>
            <div className="h-1 w-24 bg-gradient-to-r from-primary via-accent to-transparent rounded-full" />
          </div>

          {gameState === "playing" && (
            <div className="text-right space-y-3 backdrop-blur-sm bg-card/30 border border-border/50 rounded-xl p-4">
              <div className="font-mono text-xs text-muted-foreground tracking-[0.15em] uppercase flex items-center gap-3 justify-end">
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3 w-3 text-primary" />
                  Level {level}
                </span>
                <span className="text-border">•</span>
                <span>{anticipationAccuracy.toFixed(1)}% Accuracy</span>
              </div>
              <div className="flex items-center gap-3 justify-end">
                <span className="text-xs text-muted-foreground font-mono tracking-wider">FIELD</span>
                <div className="w-40 h-2.5 bg-secondary/50 rounded-full overflow-hidden border border-border/30">
                  <div
                    className="h-full bg-gradient-to-r from-primary via-accent to-primary transition-all duration-500 ease-out relative"
                    style={{ width: `${predictiveField}%` }}
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-pulse" />
                  </div>
                </div>
                <span className="text-xs font-mono text-primary font-bold min-w-[3ch]">
                  {Math.round(predictiveField)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {gameState === "intro" && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-background via-background to-background/95 backdrop-blur-md">
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-1/4 left-1/4 animate-float-slow opacity-20 hover:opacity-40 transition-opacity duration-700">
              <div
                className="text-4xl font-light text-primary/60 tracking-wider"
                style={{ fontFamily: "Georgia, serif" }}
              >
                <div className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">A</span>
                    <span className="text-2xl -mt-2 -ml-2">w</span>
                    <span className="text-3xl">=</span>
                  </div>
                  <div className="border-t-2 border-primary/40 w-32 my-1" />
                  <div className="flex flex-col items-center text-2xl">
                    <div className="mb-1">⟨φ|A|ψ⟩</div>
                    <div className="border-t border-primary/40 w-24" />
                    <div className="mt-1">⟨φ|ψ⟩</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="absolute top-2/3 right-1/4 animate-float-medium opacity-15 hover:opacity-35 transition-opacity duration-700">
              <div
                className="text-3xl font-light text-accent/50 tracking-wider"
                style={{ fontFamily: "Georgia, serif" }}
              >
                <div className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">A</span>
                    <span className="text-xl -mt-1.5 -ml-1.5">w</span>
                    <span className="text-2xl">=</span>
                  </div>
                  <div className="border-t-2 border-accent/30 w-24 my-0.5" />
                  <div className="flex flex-col items-center text-xl">
                    <div className="mb-0.5">⟨φ|A|ψ⟩</div>
                    <div className="border-t border-accent/30 w-20" />
                    <div className="mt-0.5">⟨φ|ψ⟩</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="absolute bottom-1/4 left-1/3 animate-float-fast opacity-10 hover:opacity-30 transition-opacity duration-700">
              <div
                className="text-5xl font-light text-primary/40 tracking-wider"
                style={{ fontFamily: "Georgia, serif" }}
              >
                <div className="flex flex-col items-center gap-1.5">
                  <div className="flex items-center gap-4">
                    <span className="text-4xl">A</span>
                    <span className="text-3xl -mt-2 -ml-3">w</span>
                    <span className="text-4xl">=</span>
                  </div>
                  <div className="border-t-2 border-primary/30 w-40 my-1.5" />
                  <div className="flex flex-col items-center text-3xl">
                    <div className="mb-1">⟨φ|A|ψ⟩</div>
                    <div className="border-t border-primary/30 w-32" />
                    <div className="mt-1">⟨φ|ψ⟩</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="text-center space-y-12 max-w-3xl px-8">
            <div className="space-y-6">
              <div className="inline-block">
                <h1
                  className="text-8xl font-black text-primary tracking-tighter glow-text mb-4"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  ANTICIPATE
                </h1>
                <div className="h-1.5 w-full bg-gradient-to-r from-transparent via-primary to-transparent rounded-full" />
              </div>
              <p className="text-2xl text-muted-foreground font-mono tracking-wide">
                Don&apos;t react. <span className="text-primary font-bold">Anticipate.</span>
              </p>
            </div>

            <div className="space-y-6 text-left bg-gradient-to-br from-card/60 to-card/30 border border-border/50 rounded-2xl p-8 backdrop-blur-sm shadow-2xl">
              <div className="space-y-4 text-base leading-relaxed">
                <p className="text-foreground/90">
                  Synchronize with events <span className="text-primary font-semibold">before they occur</span>. Press{" "}
                  <kbd className="px-3 py-1.5 bg-secondary text-secondary-foreground rounded-lg text-sm font-mono border border-border shadow-sm">
                    SPACE
                  </kbd>{" "}
                  or{" "}
                  <kbd className="px-3 py-1.5 bg-secondary text-secondary-foreground rounded-lg text-sm font-mono border border-border shadow-sm">
                    CLICK
                  </kbd>{" "}
                  to anticipate the next pulse.
                </p>
                <p className="text-foreground/90">
                  Watch for <span className="text-accent font-semibold">subtle visual hints</span>—ripples, waves, and
                  geometric distortions that foreshadow upcoming events. The closer your timing, the more harmonious the
                  soundscape becomes.
                </p>
                <p className="text-foreground/90">
                  Your <span className="text-primary font-semibold">predictive field</span> grows with each correct
                  anticipation. Reach a state of flow where you co-create the pattern.
                </p>
              </div>
            </div>

            <Button
              size="lg"
              onClick={startGame}
              className="pointer-events-auto text-lg px-10 py-7 bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-primary-foreground font-bold tracking-wide shadow-lg hover:shadow-primary/50 transition-all duration-300 hover:scale-105 rounded-xl"
            >
              <Play className="mr-2 h-6 w-6" />
              Begin Synchronization
            </Button>
          </div>
        </div>
      )}

      {gameState === "playing" && (
        <div className="absolute bottom-8 right-8">
          <Button
            variant="outline"
            size="icon"
            onClick={resetGame}
            className="pointer-events-auto h-12 w-12 bg-card/50 backdrop-blur-md border-border/50 hover:bg-card hover:border-primary/50 transition-all duration-300 hover:scale-110 rounded-xl shadow-lg"
          >
            <RotateCcw className="h-5 w-5" />
          </Button>
        </div>
      )}

      {gameState === "playing" && (
        <div className="absolute bottom-8 left-8 pointer-events-none">
          <div className="text-sm text-muted-foreground font-mono tracking-wider bg-card/30 backdrop-blur-sm border border-border/30 rounded-lg px-4 py-2">
            <kbd className="text-primary font-bold">SPACE</kbd> / <kbd className="text-primary font-bold">CLICK</kbd> to
            anticipate
          </div>
        </div>
      )}

      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 pointer-events-auto">
        <a
          href="https://vers3dynamics.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-muted-foreground/60 hover:text-primary font-mono tracking-wider transition-colors duration-300 bg-card/20 backdrop-blur-sm border border-border/20 hover:border-primary/30 rounded-lg px-4 py-2 hover:bg-card/40"
        >
          Created by <span className="text-primary font-semibold">Vers3Dynamics</span>
        </a>
      </div>
    </div>
  )
}
