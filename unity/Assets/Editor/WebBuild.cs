using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace Bm.Match.EditorTools
{
    /// <summary>
    /// Builds the match for the app. From a terminal:
    /// Unity -batchmode -quit -projectPath unity -buildTarget WebGL -executeMethod Bm.Match.EditorTools.WebBuild.Run -logFile build.log
    /// </summary>
    public static class WebBuild
    {
        const string Scene = "Assets/Match/Match.unity", Output = "Build/web";

        [MenuItem("Bm/Set up project")]
        public static void SetUp()
        {
            PlayerSettings.companyName = "Bm";
            PlayerSettings.productName = "Match";
            PlayerSettings.SplashScreen.show = false; // Unity 6 leaves its logo at the start up to us
            PlayerSettings.SplashScreen.showUnityLogo = false;
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.runInBackground = true;
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.WebGL, new[] { GraphicsDeviceType.OpenGLES3 });
            PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.WebGL, ManagedStrippingLevel.Medium);
            PlayerSettings.WebGL.template = "PROJECT:Bm";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
            PlayerSettings.WebGL.nameFilesAsHashes = false;
            PlayerSettings.WebGL.dataCaching = false;
            GraphicsSettings.defaultRenderPipeline = null;
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = null;
                QualitySettings.antiAliasing = 4;
                QualitySettings.shadows = UnityEngine.ShadowQuality.Disable;
                QualitySettings.anisotropicFiltering = AnisotropicFiltering.Enable;
                QualitySettings.globalTextureMipmapLimit = 0;
            }
            if (!File.Exists(Scene))
            {
                // Everything is made at run time, so the scene only has to exist.
                var s = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                RenderSettings.skybox = null;
                EditorSceneManager.SaveScene(s, Scene);
            }
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Scene, true) };
            AssetDatabase.SaveAssets();
        }

        [MenuItem("Bm/Build for the app")]
        public static void Run()
        {
            SetUp();
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions { scenes = new[] { Scene }, locationPathName = Output, target = BuildTarget.WebGL, options = BuildOptions.None });
            Debug.Log($"Bm build: {report.summary.result}, {report.summary.totalErrors} errors, {report.summary.totalSize / 1048576f:0.0} MB, {report.summary.totalTime.TotalSeconds:0} s");
            if (Application.isBatchMode && report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }

    /// <summary>Import settings live here instead of in the Inspector, so a fresh checkout always matches.</summary>
    sealed class TextureRules : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            if (!assetPath.Contains("Match/Resources/Textures")) return;
            var t = (TextureImporter)assetImporter;
            string name = Path.GetFileNameWithoutExtension(assetPath);
            if (name == "people_relief" || name == "people_head_relief") t.textureType = TextureImporterType.NormalMap;
            t.sRGBTexture = name != "people_relief" && name != "people_head_relief" && name != "wood" && name != "people_shoe" && !name.StartsWith("people_wear", StringComparison.Ordinal);    // amounts, not colours
            t.mipmapEnabled = true;
            t.anisoLevel = 4;
            t.wrapMode = name == "wood" ? TextureWrapMode.Repeat : TextureWrapMode.Clamp;
            t.alphaIsTransparency = name.StartsWith("hair", StringComparison.Ordinal) || name == "people_hair" || name == "brows" || name == "crowd";
            t.maxTextureSize = name.StartsWith("people_dark", StringComparison.Ordinal) || name.StartsWith("people_light", StringComparison.Ordinal) ? 2048 : name == "crowd" || name == "crowd_people" ? 4096 : name == "wood" || name == "people_relief" || name == "people_head_relief" ? 2048 : 1024;
            if (name.StartsWith("crowd", StringComparison.Ordinal)) t.npotScale = TextureImporterNPOTScale.None;
            // Without this, fans in the upper rows thin out and disappear.
            t.mipMapsPreserveCoverage = name == "crowd";
            t.alphaTestReferenceValue = 0.5f;
            t.textureCompression = name == "wood" || name == "eyes" ? TextureImporterCompression.Uncompressed : TextureImporterCompression.CompressedHQ;
        }
    }
}
