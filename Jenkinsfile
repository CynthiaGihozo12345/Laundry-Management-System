// pipeline {
//     agent any

//     environment {
//         IMAGE_NAME = 'laundry-service'
//         IMAGE_TAG = "${BUILD_NUMBER}"
//     }

//     stages {
//         stage('Checkout') {
//             steps {
//                 checkout scm
//             }
//         }

//         stage('Install Dependencies') {
//             steps {
//                 sh 'npm ci'
//             }
//         }

//         stage('Automated Tests') {
//             steps {
//                 sh 'npm test'
//             }
//         }

//         stage('Build Docker Image') {
//             steps {
//                 sh 'docker build -t ${IMAGE_NAME}:${IMAGE_TAG} .'
//             }
//         }

//         // This stage assumes the Jenkins agent has kubectl configured
//         // for the target Kubernetes cluster and can access the built image.
//         // stage('Deploy to Kubernetes') {
//         //     steps {
//         //         sh 'kubectl apply -f k8s/'
//         //         sh 'kubectl set image deployment/laundry-app laundry-app=${IMAGE_NAME}:${IMAGE_TAG}'
//         //         sh 'kubectl rollout status deployment/laundry-app --timeout=120s'
//         //     }
//         // }
//     }

//     post {
//         success {
//             echo 'Laundry application pipeline completed successfully.'
//         }
//         failure {
//             echo 'Pipeline failed. Review the stage logs.'
//         }
//     }
// }

pipeline {
    agent any

    environment {
        IMAGE_NAME = 'laundry-service'
        IMAGE_TAG = "${BUILD_NUMBER}"
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Automated Tests') {
            steps {
                sh 'npm test'
            }
        }

        stage('Build Docker Image') {
            steps {
                sh 'docker build -t ${IMAGE_NAME}:${IMAGE_TAG} .'
            }
        }

        stage('Deploy to Render') {
            steps {
                withCredentials([
                    string(
                        credentialsId: 'render-deploy-hook',
                        variable: 'RENDER_DEPLOY_HOOK'
                    )
                ]) {
                    sh '''
                        echo "Triggering FreshFold deployment on Render..."
                        curl --fail --silent --show-error \
                            --request POST "$RENDER_DEPLOY_HOOK"
                    '''
                }
            }
        }
    }

    post {
        success {
            echo 'FreshFold CI/CD pipeline completed successfully!'
            echo 'Render deployment has been triggered.'
        }

        failure {
            echo 'Pipeline failed. Review the stage logs.'
        }
    }
}
