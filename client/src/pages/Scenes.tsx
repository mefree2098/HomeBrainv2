import { requestFailure } from "@/api/requestError"
import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Play,
  PowerOff,
  Plus,
  Layers3,
  Clock3,
  Moon,
  Sun,
  Shield,
  Heart,
  Palette,
  Settings,
  MessageSquare,
  Send,
  Edit,
  Trash2
} from "lucide-react"
import { getScenes, activateScene, deactivateScene, createScene, createSceneFromNaturalLanguage, updateScene, deleteScene, type SceneRecord } from "@/api/scenes"
import { getDeviceGroups, getDevices, type DeviceGroupSummary, type DeviceRecord } from "@/api/devices"
import { AlexaExposureControl } from "@/components/alexa/AlexaExposureControl"
import { useToast } from "@/hooks/useToast"
import { useForm } from "react-hook-form"
import { SceneEditDialog } from "@/components/scenes/SceneEditDialog"
import { useFavorites } from "@/hooks/useFavorites"
import { useAuth } from "@/contexts/AuthContext"
import { useAlexaExposureRegistry } from "@/hooks/useAlexaExposureRegistry"

const formatLastTriggered = (value?: string | null) => {
  if (!value) {
    return "Last triggered: never"
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return "Last triggered: unknown"
  }

  return `Last triggered: ${date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  })}`
}

const mergeTriggeredScene = (current: SceneRecord, updated?: SceneRecord): SceneRecord => ({
  ...current,
  ...(updated || {}),
  active: false,
  activationCount: updated?.activationCount ?? ((current.activationCount || 0) + 1),
  lastActivated: updated?.lastActivated ?? new Date().toISOString()
})

export function Scenes() {
  const { toast } = useToast()
  const { isAdmin } = useAuth()
  const {
    loading: loadingAlexaExposure,
    getExposure,
    saveExposure
  } = useAlexaExposureRegistry(isAdmin)
  const [scenes, setScenes] = useState<SceneRecord[]>([])
  const [devices, setDevices] = useState<DeviceRecord[]>([])
  const [groups, setGroups] = useState<DeviceGroupSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [isNaturalLanguageDialogOpen, setIsNaturalLanguageDialogOpen] = useState(false)
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [selectedScene, setSelectedScene] = useState<any>(null)
  const { register, handleSubmit, reset } = useForm()
  const {
    favoriteSceneIds,
    toggleSceneFavorite,
    hasProfile,
    pendingSceneIds
  } = useFavorites()

  useEffect(() => {
    const fetchData = async () => {
      try {
        console.log('Fetching scenes and devices data')
        const [scenesData, devicesData, groupsData] = await Promise.all([
          getScenes(),
          getDevices(),
          getDeviceGroups()
        ])
        
        setScenes(scenesData.scenes)
        setDevices(devicesData.devices)
        setGroups(groupsData.groups)
      } catch (error) {
        console.error('Failed to fetch data:', error)
        toast({
          title: "Error",
          description: requestFailure(error).message || "Failed to load scenes data",
          variant: "destructive"
        })
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [toast])

  const handleSceneActivation = async (sceneId: string, sceneName: string) => {
    try {
      console.log('Activating scene:', { sceneId, sceneName })
      const result = await activateScene({ sceneId, waitForCompletion: false })
      toast({
        title: "Scene Triggered",
        description: `${sceneName} scene has been triggered successfully`
      })
      
      setScenes(prev => prev.map(scene => 
        scene._id === sceneId 
          ? mergeTriggeredScene(scene, result.scene)
          : scene
      ))
    } catch (error) {
      console.error('Failed to activate scene:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to activate scene",
        variant: "destructive"
      })
    }
  }

  const handleSceneDeactivation = async (sceneId: string, sceneName: string) => {
    try {
      console.log('Deactivating scene:', { sceneId, sceneName })
      await deactivateScene({ sceneId })
      toast({
        title: "Scene Deactivated",
        description: `${sceneName} scene has been deactivated successfully`
      })

      setScenes(prev => prev.map(scene =>
        scene._id === sceneId
          ? { ...scene, active: false }
          : scene
      ))
    } catch (error) {
      console.error('Failed to deactivate scene:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to deactivate scene",
        variant: "destructive"
      })
    }
  }

  const handleCreateScene = async (data: any) => {
    try {
      console.log('Creating new scene:', data)
      const result = await createScene({
        name: data.name,
        description: data.description,
        devices: [] // In a real app, this would be selected devices
      })

      setScenes(prev => [...prev, result.scene])
      setIsCreateDialogOpen(false)
      reset()

      toast({
        title: "Scene Created",
        description: "New scene has been created successfully"
      })
    } catch (error) {
      console.error('Failed to create scene:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to create scene",
        variant: "destructive"
      })
    }
  }

  const handleCreateSceneFromNaturalLanguage = async (data: any) => {
    setIsProcessing(true)
    try {
      console.log('Creating scene from natural language:', data.description)
      const result = await createSceneFromNaturalLanguage({ description: data.description })

      setScenes(prev => [...prev, result.scene])
      setIsNaturalLanguageDialogOpen(false)
      reset()

      toast({
        title: "Scene Created",
        description: "Your scene has been created successfully from natural language"
      })
    } catch (error) {
      console.error('Failed to create scene from natural language:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to create scene from natural language",
        variant: "destructive"
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleEditScene = (scene: any) => {
    setSelectedScene(scene)
    setIsEditDialogOpen(true)
  }

  const handleUpdateScene = async (sceneData: any) => {
    if (!selectedScene) return

    try {
      console.log('Updating scene:', selectedScene._id, sceneData)
      const result = await updateScene(selectedScene._id, sceneData)

      setScenes(prev => prev.map(scene =>
        scene._id === selectedScene._id ? result.scene : scene
      ))
      setIsEditDialogOpen(false)
      setSelectedScene(null)

      toast({
        title: "Scene Updated",
        description: "Scene has been updated successfully"
      })
    } catch (error) {
      console.error('Failed to update scene:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to update scene",
        variant: "destructive"
      })
    }
  }

  const handleDeleteScene = async (sceneId: string, sceneName: string) => {
    if (!confirm(`Are you sure you want to delete the "${sceneName}" scene?`)) {
      return
    }

    try {
      console.log('Deleting scene:', sceneId)
      await deleteScene(sceneId)

      setScenes(prev => prev.filter(scene => scene._id !== sceneId))

      toast({
        title: "Scene Deleted",
        description: `"${sceneName}" scene has been deleted successfully`
      })
    } catch (error) {
      console.error('Failed to delete scene:', error)
      toast({
        title: "Error",
        description: requestFailure(error).message || "Failed to delete scene",
        variant: "destructive"
      })
    }
  }

  const handleSaveAlexaExposure = async (scene: any, payload: {
    enabled: boolean
    friendlyName: string
    aliases: string[]
    roomHint: string
  }) => {
    const exposure = await saveExposure('scene', scene._id, payload)
    toast({
      title: "Alexa settings saved",
      description: `${scene.name} is ${payload.enabled ? "now" : "no longer"} exposed to Alexa.`
    })
    return exposure
  }

  const getSceneIcon = (name: string) => {
    const lowerName = name.toLowerCase()
    if (lowerName.includes('movie') || lowerName.includes('night')) return <Moon className="h-6 w-6" />
    if (lowerName.includes('morning') || lowerName.includes('good morning')) return <Sun className="h-6 w-6" />
    if (lowerName.includes('away') || lowerName.includes('security')) return <Shield className="h-6 w-6" />
    if (lowerName.includes('romantic') || lowerName.includes('dinner')) return <Heart className="h-6 w-6" />
    return <Palette className="h-6 w-6" />
  }

  const getSceneGradient = (name: string) => {
    const lowerName = name.toLowerCase()
    if (lowerName.includes('movie') || lowerName.includes('night')) return "from-purple-500 to-indigo-600"
    if (lowerName.includes('morning') || lowerName.includes('good morning')) return "from-yellow-500 to-orange-600"
    if (lowerName.includes('away') || lowerName.includes('security')) return "from-red-500 to-pink-600"
    if (lowerName.includes('romantic') || lowerName.includes('dinner')) return "from-pink-500 to-rose-600"
    return "from-blue-500 to-purple-600"
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    )
  }

  const triggeredSceneCount = scenes.filter((scene) => (
    Boolean(scene.lastActivated) || (Number(scene.activationCount) || 0) > 0
  )).length

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Smart Scenes
          </h1>
          <p className="text-muted-foreground mt-2">
            {isAdmin
              ? "Create and manage scenes for different occasions"
              : "Browse and activate the scenes your admin has already configured"}
          </p>
        </div>

        {isAdmin ? (
        <div className="flex gap-2">
          <Dialog open={isNaturalLanguageDialogOpen} onOpenChange={setIsNaturalLanguageDialogOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gradient-to-r from-purple-500 to-pink-600 hover:from-purple-600 hover:to-pink-700 text-white shadow-lg">
                <MessageSquare className="h-4 w-4 mr-2" />
                Natural Language
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-background/95 dark:bg-slate-950/95 border border-border/60" aria-describedby="natural-language-scene-description">
              <DialogHeader>
                <DialogTitle>Create Scene with Natural Language</DialogTitle>
                <DialogDescription id="natural-language-scene-description">
                  Describe your scene in natural language and let AI convert it into a working scene.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit(handleCreateSceneFromNaturalLanguage)} className="space-y-4">
                <div>
                  <label className="text-sm font-medium">Describe your scene</label>
                  <Textarea
                    {...register("description", { required: true })}
                    placeholder="e.g., Movie night scene: dim living room lights to 20%, turn off kitchen lights, and close the living room blinds"
                    className="mt-1 min-h-[100px]"
                  />
                </div>
                <div className="text-xs text-muted-foreground bg-blue-50 dark:bg-blue-950/30 p-3 rounded">
                  <p className="font-medium mb-2">Examples:</p>
                  <ul className="space-y-1">
                    <li>• "Create a romantic dinner scene with bedroom lights at 50% and soft music"</li>
                    <li>• "Good morning scene: open all blinds and turn on kitchen lights"</li>
                    <li>• "Away mode: turn off all lights, lock all doors, and set thermostat to 68°"</li>
                  </ul>
                </div>
                <div className="flex gap-2 pt-4">
                  <Button type="submit" className="flex-1" disabled={isProcessing}>
                    {isProcessing ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" />
                        Create Scene
                      </>
                    )}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setIsNaturalLanguageDialogOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 text-white shadow-lg">
                <Plus className="h-4 w-4 mr-2" />
                Create Scene
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-background/95 dark:bg-slate-950/95 border border-border/60" aria-describedby="create-scene-description">
              <DialogHeader>
                <DialogTitle>Create New Scene</DialogTitle>
                <DialogDescription id="create-scene-description">
                  Create a new scene to control multiple devices with a single command or action.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit(handleCreateScene)} className="space-y-4">
                <div>
                  <label className="text-sm font-medium">Scene Name</label>
                  <Input
                    {...register("name", { required: true })}
                    placeholder="e.g., Cozy Evening"
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Description</label>
                  <Textarea
                    {...register("description")}
                    placeholder="Describe what this scene does..."
                    className="mt-1"
                  />
                </div>
                <div className="flex gap-2 pt-4">
                  <Button type="submit" className="flex-1">Create Scene</Button>
                  <Button type="button" variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        ) : null}
      </div>

      {!isAdmin ? (
        <div className="rounded-[1.5rem] border border-border/70 bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Standard users can activate scenes but cannot create, edit, or delete them.
        </div>
      ) : null}

      {/* Scene Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20 border-blue-200 dark:border-blue-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Scenes</CardTitle>
            <Palette className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">
              {scenes.length}
            </div>
            <p className="text-xs text-blue-600/80 dark:text-blue-400/80">
              Available scenes
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/20 dark:to-green-800/20 border-green-200 dark:border-green-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Triggered Scenes</CardTitle>
            <Clock3 className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-700 dark:text-green-300">
              {triggeredSceneCount}
            </div>
            <p className="text-xs text-green-600/80 dark:text-green-400/80">
              Have run at least once
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/20 dark:to-purple-800/20 border-purple-200 dark:border-purple-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Devices</CardTitle>
            <Settings className="h-4 w-4 text-purple-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-700 dark:text-purple-300">
              {devices.length}
            </div>
            <p className="text-xs text-purple-600/80 dark:text-purple-400/80">
              Available for scenes
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Scenes Grid */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {scenes.map((scene) => {
          const isFavorite = favoriteSceneIds.has(scene._id)
          const isPendingFavorite = pendingSceneIds.has(scene._id)

          return (
            <Card key={scene._id} className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 overflow-hidden">
              <div className={`h-2 bg-gradient-to-r ${getSceneGradient(scene.name)}`} />
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`p-3 rounded-full bg-gradient-to-r ${getSceneGradient(scene.name)} text-white`}>
                      {getSceneIcon(scene.name)}
                    </div>
                    <div>
                      <CardTitle className="text-lg">{scene.name}</CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">
                        {scene.description}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`h-8 w-8 ${isFavorite ? 'text-red-500 hover:text-red-500' : 'text-muted-foreground hover:text-red-500'}`}
                      onClick={() => toggleSceneFavorite(scene._id, !isFavorite)}
                      disabled={!hasProfile || isPendingFavorite}
                      aria-label={isFavorite ? `Remove ${scene.name} from favorites` : `Add ${scene.name} to favorites`}
                    >
                      <Heart className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
                    </Button>
                    <Badge variant="outline">
                      {(Number(scene.activationCount) || 0)}x
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock3 className="h-3.5 w-3.5" />
                  <span>{formatLastTriggered(scene.lastActivated)}</span>
                </div>

                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>
                    {(scene.deviceActions?.length || 0) + (scene.groupActions?.length || 0)} action{((scene.deviceActions?.length || 0) + (scene.groupActions?.length || 0)) === 1 ? "" : "s"}
                  </span>
                  <span>
                    {(getExposure('scene', scene._id)?.enabled)
                      ? "Alexa enabled"
                      : "Voice enabled"}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      onClick={() => handleSceneActivation(scene._id, scene.name)}
                      className={`bg-gradient-to-r ${getSceneGradient(scene.name)} hover:shadow-lg transition-all duration-200 text-white border-0`}
                    >
                      <Play className="h-4 w-4 mr-2" />
                      Trigger
                    </Button>
                    <Button
                      onClick={() => handleSceneDeactivation(scene._id, scene.name)}
                      variant="outline"
                      className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/30"
                    >
                      <PowerOff className="h-4 w-4 mr-2" />
                      Deactivate
                    </Button>
                  </div>
                  {isAdmin ? (
                    <div className="flex gap-2">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => handleEditScene(scene)}
                        className="flex-1 hover:bg-blue-50 dark:hover:bg-blue-950/20"
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => handleDeleteScene(scene._id, scene.name)}
                        className="flex-1 hover:bg-red-50 dark:hover:bg-red-950/20 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {isAdmin ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/15 px-3 py-2">
                    <div className="text-xs text-muted-foreground">
                      Project this scene to Alexa without an invocation keyword.
                    </div>
                    <AlexaExposureControl
                      entityType="scene"
                      entityId={scene._id}
                      entityName={scene.name}
                      exposure={getExposure('scene', scene._id)}
                      loading={loadingAlexaExposure}
                      onSave={(payload) => handleSaveAlexaExposure(scene, payload)}
                      compact
                    />
                  </div>
                ) : null}

                {(scene.groupActions?.length || 0) > 0 ? (
                  <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/15 px-3 py-2 text-xs text-muted-foreground">
                    <Layers3 className="h-4 w-4" />
                    Includes {scene.groupActions?.length || 0} device group action{(scene.groupActions?.length || 0) === 1 ? "" : "s"}
                  </div>
                ) : null}

                <div className="text-xs text-muted-foreground bg-gray-50 dark:bg-gray-800 p-2 rounded">
                  <strong>Voice command:</strong> "Hey Anna, activate {scene.name}"
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Edit Scene Dialog */}
      <SceneEditDialog
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        scene={selectedScene}
        devices={devices}
        groups={groups}
        onSave={handleUpdateScene}
      />

      {scenes.length === 0 && (
        <Card className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-sm border border-border/50 shadow-lg">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Palette className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Scenes Created</h3>
            <p className="text-muted-foreground text-center mb-4">
              {isAdmin
                ? "Create your first scene to control multiple devices with a single command"
                : "No shared scenes are available yet."}
            </p>
            {isAdmin ? (
              <Button
                onClick={() => setIsCreateDialogOpen(true)}
                className="bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 text-white"
              >
                <Plus className="h-4 w-4 mr-2" />
                Create Your First Scene
              </Button>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
