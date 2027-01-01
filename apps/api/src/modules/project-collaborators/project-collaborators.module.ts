// apps/api/src/modules/project-collaborators/project-collaborators.module.ts
import { Module, forwardRef } from '@nestjs/common';
import { EnumModule } from '../enum/enum.module';
import { ProjectCollaboratorsController } from './controllers/project-collaborators.controller';
import { ProjectCollaboratorsRepository } from './repositories/project-collaborators.repository';
import { ProjectCollaboratorsService } from './services/project-collaborators.service';
import { MembershipsModule } from '../memberships/memberships.module';
import { ProjectsModule } from '../projects/project.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    EnumModule,
    MembershipsModule,
    UsersModule,
    forwardRef(() => ProjectsModule),
  ],
  controllers: [ProjectCollaboratorsController],
  providers: [ProjectCollaboratorsService, ProjectCollaboratorsRepository],
  exports: [ProjectCollaboratorsRepository],
})
export class ProjectCollaboratorsModule {}
